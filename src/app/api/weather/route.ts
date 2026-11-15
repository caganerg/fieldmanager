import { NextRequest, NextResponse } from "next/server";

import { clientKey, createRateLimiter, tooManyRequests } from "@/lib/server/rate-limit";
import { requireAccount } from "@/lib/server/session";

interface ForecastItem {
  dt_txt: string;
  [key: string]: unknown;
}

// The OpenWeather quota is shared by the whole installation, so the route is
// behind the session like the rest: it used to answer anyone who could reach
// the server, and the cap below is counted against an address the caller can
// write for itself. The cap is what is left to keep one signed-in client from
// burning through the quota on its own.
const limiter = createRateLimiter({ windowMs: 60_000, max: 20 });

// A wedged upstream should not hold a connection open indefinitely.
const UPSTREAM_TIMEOUT_MS = 15_000;

export async function GET(request: NextRequest) {
  // First, so a guest is neither counted nor answered: counted, a guest could
  // use up the limit of everybody behind the same address.
  const auth = await requireAccount(request);
  if ("response" in auth) return auth.response;

  if (limiter.isLimited(clientKey(request))) {
    return tooManyRequests(
      "Çok fazla hava durumu isteği. Lütfen kısa süre sonra yeniden deneyin.",
      60
    );
  }

  const searchParams = request.nextUrl.searchParams;
  const rawLat = searchParams.get("lat");
  const rawLon = searchParams.get("lon");

  if (!rawLat || !rawLon) {
    return NextResponse.json({ error: "Enlem ve boylam gereklidir." }, { status: 400 });
  }

  // Stricter than `parseFloat`, which would read "41.5abc" as 41.5. The only
  // caller sends a plain number, so refusing the rest costs nothing.
  const lat = Number(rawLat);
  const lon = Number(rawLon);

  // Validate coordinates to prevent parameter injection & invalid geo queries
  if (Number.isNaN(lat) || Number.isNaN(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
    return NextResponse.json({ error: "Koordinat değerleri geçersiz." }, { status: 400 });
  }

  // The key is only ever read from the server environment. It is never accepted
  // from the request, so it cannot leak into browser storage, URLs or logs.
  const API_KEY = (process.env.OPENWEATHER_API_KEY || "").trim();

  if (!API_KEY) {
    // `configured: false` lets the client show a setup hint rather than an error.
    return NextResponse.json({
      configured: false,
      error: "Hava durumu bu sunucuda yapılandırılmamış."
    }, { status: 503 });
  }

  // Guard against a malformed value in the environment reaching the upstream API
  if (!/^[a-zA-Z0-9_-]{16,64}$/.test(API_KEY)) {
    return NextResponse.json({
      configured: false,
      error: "Tanımlı OPENWEATHER_API_KEY biçimi hatalı."
    }, { status: 503 });
  }

  try {
    const encodedLat = encodeURIComponent(lat.toString());
    const encodedLon = encodeURIComponent(lon.toString());
    const encodedKey = encodeURIComponent(API_KEY);

    const urls = [
      `https://api.openweathermap.org/data/2.5/weather?lat=${encodedLat}&lon=${encodedLon}&appid=${encodedKey}&units=metric&lang=tr`,
      `https://api.openweathermap.org/data/2.5/forecast?lat=${encodedLat}&lon=${encodedLon}&appid=${encodedKey}&units=metric&lang=tr`
    ];

    const [currentRes, forecastRes] = await Promise.all(
      urls.map((url) =>
        fetch(url, {
          headers: {
            "Accept": "application/json",
            "User-Agent": "FieldManager/1.0",
          },
          next: { revalidate: 600 }, // Cache weather responses for 10 minutes to save API quota
          signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
        })
      )
    );

    if (!currentRes.ok || !forecastRes.ok) {
      const errorMsg = !currentRes.ok && currentRes.status === 401 ? "API anahtarı geçersiz." : "Hava durumu sağlayıcısından veri alınamadı.";
      return NextResponse.json({ error: errorMsg }, { status: 502 });
    }

    const currentData = await currentRes.json();
    const forecastData = await forecastRes.json();

    // forecastData.list contains 3-hour intervals for 5 days.
    // Pick one representative entry per day (midday when available, otherwise the
    // first entry of that day) in a single pass over the list.
    const byDate = new Map<string, ForecastItem>();

    if (Array.isArray(forecastData?.list)) {
      for (const item of forecastData.list as ForecastItem[]) {
        if (!item?.dt_txt) continue;
        const [date, time] = item.dt_txt.split(" ");
        // Keep the first entry seen for a day, then upgrade to the midday reading
        // when it comes along (a day has at most one 12:00:00 entry).
        if (!byDate.has(date) || time === "12:00:00") {
          byDate.set(date, item);
        }
      }
    }

    const dailyForecasts: ForecastItem[] = Array.from(byDate.values());

    return NextResponse.json(
      {
        current: currentData,
        forecast: dailyForecasts
      },
      {
        // Not `public`: this is an answer to a signed-in account, and a proxy
        // in front of the app that kept it would hand it to a guest. The
        // upstream requests above are still cached for ten minutes, which is
        // what spares the quota.
        headers: { "Cache-Control": "no-store" }
      }
    );
    
  } catch (error) {
    console.error("Weather API request failure:", error instanceof Error ? error.message : "Unknown error");
    return NextResponse.json({ error: "Sunucu hatası oluştu." }, { status: 500 });
  }
}

