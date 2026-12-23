import menuHandler from "../lib/menu-api.js";
const ALLOWED_ORIGINS = new Set([
  "https://zistogr.vercel.app",
  "https://zisto.app",
  "https://www.zisto.app",
]);

function setCorsHeaders(req: any, res: any) {
  const origin = req.headers.origin;

  if (origin && ALLOWED_ORIGINS.has(origin)) {
    res.setHeader(
      "Access-Control-Allow-Origin",
      origin,
    );
  }

  res.setHeader("Vary", "Origin");

  res.setHeader(
    "Access-Control-Allow-Methods",
    "GET, POST, PATCH, DELETE, OPTIONS",
  );

  res.setHeader(
    "Access-Control-Allow-Headers",
    "Content-Type, Authorization",
  );

  res.setHeader(
    "Cache-Control",
    "no-store",
  );
}

async function supabaseRequest({
  supabaseUrl,
  supabaseSecretKey,
  path,
  method = "GET",
  headers = {},
  body,
}: {
  supabaseUrl: string;
  supabaseSecretKey: string;
  path: string;
  method?: string;
  headers?: Record<string, string>;
  body?: unknown;
}) {
  return fetch(`${supabaseUrl}${path}`, {
    method,
    headers: {
      apikey: supabaseSecretKey,
      Authorization: `Bearer ${supabaseSecretKey}`,
      "Content-Type": "application/json",
      ...headers,
    },
    body:
      body !== undefined
        ? JSON.stringify(body)
        : undefined,
  });
}

const ATHENS_TIME_ZONE = "Europe/Athens";

function getAthensDateKey(date: Date) {
  const parts =
    new Intl.DateTimeFormat("en-CA", {
      timeZone: ATHENS_TIME_ZONE,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(date);

  const year =
    parts.find((part) => part.type === "year")
      ?.value ?? "";

  const month =
    parts.find((part) => part.type === "month")
      ?.value ?? "";

  const day =
    parts.find((part) => part.type === "day")
      ?.value ?? "";

  return `${year}-${month}-${day}`;
}

function shiftDateKey(
  dateKey: string,
  days: number,
) {
  const [year, month, day] =
    dateKey.split("-").map(Number);

  const date = new Date(
    Date.UTC(
      year,
      month - 1,
      day + days,
    ),
  );

  return [
    date.getUTCFullYear(),
    String(
      date.getUTCMonth() + 1,
    ).padStart(2, "0"),
    String(
      date.getUTCDate(),
    ).padStart(2, "0"),
  ].join("-");
}

function athensMidnightToUtc(
  dateKey: string,
) {
  const [year, month, day] =
    dateKey.split("-").map(Number);

  const targetLocalTime =
    Date.UTC(
      year,
      month - 1,
      day,
      0,
      0,
      0,
    );

  let guess = targetLocalTime;

  for (
    let index = 0;
    index < 3;
    index += 1
  ) {
    const parts =
      new Intl.DateTimeFormat(
        "en-US",
        {
          timeZone:
            ATHENS_TIME_ZONE,
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
          hourCycle: "h23",
        },
      ).formatToParts(
        new Date(guess),
      );

    const values =
      Object.fromEntries(
        parts
          .filter(
            (part) =>
              part.type !== "literal",
          )
          .map((part) => [
            part.type,
            part.value,
          ]),
      );

    const representedLocalTime =
      Date.UTC(
        Number(values.year),
        Number(values.month) - 1,
        Number(values.day),
        Number(values.hour),
        Number(values.minute),
        Number(values.second),
      );

    guess +=
      targetLocalTime -
      representedLocalTime;
  }

  return new Date(
    guess,
  ).toISOString();
}

function buildTrackingUrl(
  baseUrl: string,
  source: "nfc" | "qr",
  cardToken: string,
) {
  const url = new URL(baseUrl);

  url.searchParams.set("source", source);
  url.searchParams.set("card", cardToken);

  return url.toString();
}


function buildCardUrl(source: "nfc" | "qr", cardToken: string) {
  return `https://zisto.app/${source === "qr" ? "q" : "n"}/${encodeURIComponent(cardToken)}`;
}

async function redirectCard(
  req: any,
  res: any,
  requestUrl: URL,
  supabaseUrl: string,
  supabaseSecretKey: string,
) {
  const token = requestUrl.searchParams.get("public_token") ?? "";
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(token)) {
    return res.status(404).json({ error: "Το link δεν βρέθηκε." });
  }

  try {
    const query = new URLSearchParams({
      public_token: `eq.${token}`,
      is_active: "eq.true",
      select: "public_token,landing_pages!inner(is_active,locations!inner(business_id))",
      limit: "1",
    });
    const cardResponse = await supabaseRequest({
      supabaseUrl, supabaseSecretKey,
      path: `/rest/v1/cards?${query}`,
    });
    if (!cardResponse.ok) throw new Error("Card lookup failed");
    const [card] = await cardResponse.json();
    const page = card?.landing_pages;
    const businessId = page?.locations?.business_id;
    if (!businessId || !page.is_active) {
      return res.status(404).json({ error: "Το link δεν είναι διαθέσιμο." });
    }

    const projectQuery = new URLSearchParams({
      business_id: `eq.${businessId}`,
      status: "eq.active",
      select: "live_url",
      order: "created_at.desc",
      limit: "1",
    });
    const projectResponse = await supabaseRequest({
      supabaseUrl, supabaseSecretKey,
      path: `/rest/v1/connected_projects?${projectQuery}`,
    });
    if (!projectResponse.ok) throw new Error("Smart Link lookup failed");
    const [project] = await projectResponse.json();
    if (!project?.live_url) {
      return res.status(404).json({ error: "Το Smart Link δεν είναι διαθέσιμο." });
    }

    const destination = new URL(project.live_url);
    if (!["https:", "http:"].includes(destination.protocol) || destination.username || destination.password) {
      throw new Error("Invalid Smart Link destination");
    }
    const source = requestUrl.searchParams.get("source") === "qr" ? "qr" : "nfc";
    res.setHeader("Location", buildTrackingUrl(destination.toString(), source, card.public_token));
    res.setHeader("Referrer-Policy", "no-referrer");
    return res.status(302).end();
  } catch (error) {
    console.error("Card redirect failed:", error);
    return res.status(503).json({ error: "Το Smart Link δεν είναι προσωρινά διαθέσιμο." });
  }
}

export default async function handler(
  req: any,
  res: any,
) {
  if (new URL(req.url ?? "/api/cards", "https://zisto.app").searchParams.get("view") === "menu") return menuHandler(req,res);
  setCorsHeaders(req, res);

  if (req.method === "OPTIONS") {
    return res.status(204).end();
  }

  if (
    req.method !== "GET" &&
    req.method !== "POST" &&
    req.method !== "PATCH" &&
    req.method !== "DELETE"
  ) {
    return res.status(405).json({
      error: "Method not allowed",
    });
  }

  const supabaseUrl =
    process.env.SUPABASE_URL;

  const supabaseSecretKey =
    process.env.SUPABASE_SECRET_KEY;

  if (!supabaseUrl || !supabaseSecretKey) {
    return res.status(500).json({
      error: "Server configuration error",
    });
  }

  const authorization =
    req.headers.authorization ?? "";

  const accessToken =
    authorization.startsWith("Bearer ")
      ? authorization.slice(7)
      : null;

  const requestUrl =
    new URL(
      req.url ?? "/api/cards",
      `https://${req.headers.host ?? "localhost"}`,
    );

  // Public scans resolve only a token; dashboard actions still require authentication.
  if (req.method === "GET" && requestUrl.searchParams.has("public_token")) {
    return redirectCard(req, res, requestUrl, supabaseUrl, supabaseSecretKey);
  }

  const requestedBusinessId =
    requestUrl.searchParams.get(
      "business_id",
    );

  if (!accessToken) {
    return res.status(401).json({
      error: "Authentication required",
    });
  }

  try {
    /*
     * Επιβεβαίωση χρήστη.
     */
    const userResponse =
      await supabaseRequest({
        supabaseUrl,
        supabaseSecretKey,
        path: "/auth/v1/user",
        headers: {
          Authorization:
            `Bearer ${accessToken}`,
        },
      });

    if (!userResponse.ok) {
      return res.status(401).json({
        error:
          "Invalid or expired session",
      });
    }

    const user = await userResponse.json();

    /*
     * Έλεγχος admin.
     */
    const adminQuery =
      new URLSearchParams({
        user_id: `eq.${user.id}`,
        select: "user_id",
        limit: "1",
      });

    const adminResponse =
      await supabaseRequest({
        supabaseUrl,
        supabaseSecretKey,
        path:
          `/rest/v1/zisto_admins?${adminQuery.toString()}`,
      });

    if (!adminResponse.ok) {
      const errorText =
        await adminResponse.text();

      console.error(
        "Admin query failed:",
        errorText,
      );

      return res.status(500).json({
        error: "Failed to verify admin",
      });
    }

    const admins =
      await adminResponse.json();

    const isAdmin = admins.length > 0;

    /*
     * Φόρτωση membership.
     */
    const membershipQuery =
      new URLSearchParams({
        user_id: `eq.${user.id}`,
        select: "business_id,role",
        limit: "1",
      });

    const membershipResponse =
      await supabaseRequest({
        supabaseUrl,
        supabaseSecretKey,
        path:
          `/rest/v1/business_members?${membershipQuery.toString()}`,
      });

    if (!membershipResponse.ok) {
      const errorText =
        await membershipResponse.text();

      console.error(
        "Membership query failed:",
        errorText,
      );

      return res.status(500).json({
        error:
          "Failed to load membership",
      });
    }

    const memberships =
      await membershipResponse.json();

    const membership =
      memberships[0] ?? null;

    let businessId: string;

    if (
      isAdmin &&
      requestedBusinessId
    ) {
      businessId =
        requestedBusinessId;
    } else {
      if (!membership) {
        return res.status(403).json({
          error:
            "This user is not assigned to a business",
        });
      }

      businessId =
        membership.business_id;
    }

    /*
 * Active Smart Link project της επιχείρησης.
 */
const projectQuery =
  new URLSearchParams({
    business_id:
      `eq.${businessId}`,
    status: "eq.active",
    select:
      "id,name,live_url,github_url,project_key",
    order:
      "created_at.desc",
    limit: "1",
  });

const projectResponse =
  await supabaseRequest({
    supabaseUrl,
    supabaseSecretKey,
    path:
      `/rest/v1/connected_projects?${projectQuery.toString()}`,
  });

if (!projectResponse.ok) {
  const errorText =
    await projectResponse.text();

  console.error(
    "Connected project query failed:",
    errorText,
  );

  return res.status(500).json({
    error:
      "Failed to load connected Smart Link",
  });
}

const connectedProjects =
  await projectResponse.json();

const connectedProject =
  connectedProjects[0] ?? null;

const smartLinkLiveUrl =
  connectedProject?.live_url ?? null;

    /*
     * Locations της επιχείρησης.
     */
    const locationsQuery =
      new URLSearchParams({
        business_id:
          `eq.${businessId}`,
        select: "id,name",
      });

    const locationsResponse =
      await supabaseRequest({
        supabaseUrl,
        supabaseSecretKey,
        path:
          `/rest/v1/locations?${locationsQuery.toString()}`,
      });

    if (!locationsResponse.ok) {
      const errorText =
        await locationsResponse.text();

      console.error(
        "Locations query failed:",
        errorText,
      );

      return res.status(500).json({
        error:
          "Failed to load locations",
      });
    }

    const locations =
      await locationsResponse.json();

    const locationIds = locations.map(
      (location: { id: string }) =>
        location.id,
    );

    if (locationIds.length === 0) {
      if (req.method !== "GET") {
        return res.status(409).json({
          error:
            "Η επιχείρηση δεν έχει ακόμη τοποθεσία. Ολοκλήρωσε πρώτα το Smart Link setup.",
        });
      }

      return res.status(200).json({
        business_id: businessId,
        cards: [],
      });
    }

    /*
     * Landing pages των locations.
     */
    const landingPagesQuery =
      new URLSearchParams({
        location_id:
          `in.(${locationIds.join(",")})`,
        select:
          "id,name,slug,location_id",
      });

    const landingPagesResponse =
      await supabaseRequest({
        supabaseUrl,
        supabaseSecretKey,
        path:
          `/rest/v1/landing_pages?${landingPagesQuery.toString()}`,
      });

    if (!landingPagesResponse.ok) {
      const errorText =
        await landingPagesResponse.text();

      console.error(
        "Landing pages query failed:",
        errorText,
      );

      return res.status(500).json({
        error:
          "Failed to load landing pages",
      });
    }

    const landingPages =
      await landingPagesResponse.json();

    if (
  req.method === "GET" &&
  requestUrl.searchParams.get("analytics") === "card"
) {
  const cardId =
    requestUrl.searchParams.get("card_id");

  const requestedDateValue =
    requestUrl.searchParams.get("date");

  const requestedDate =
    requestedDateValue &&
    /^\d{4}-\d{2}-\d{2}$/.test(
      requestedDateValue,
    )
      ? requestedDateValue
      : null;

  if (!cardId) {
    return res.status(400).json({
      error: "Λείπει το card_id",
    });
  }

  const allowedLandingPageIds =
    landingPages.map(
      (page: { id: string }) => page.id,
    );

  const cardQuery =
    new URLSearchParams({
      id: `eq.${cardId}`,
      landing_page_id:
        `in.(${allowedLandingPageIds.join(",")})`,
      select:
        "id,name,is_active,public_token",
      limit: "1",
    });

  const cardResponse =
    await supabaseRequest({
      supabaseUrl,
      supabaseSecretKey,
      path:
        `/rest/v1/cards?${cardQuery.toString()}`,
    });

  const matchingCards =
    await cardResponse.json();

  const card =
    matchingCards[0] ?? null;

  if (!card) {
    return res.status(404).json({
      error: "Το τραπέζι δεν βρέθηκε",
    });
  }

  const todayKey =
    getAthensDateKey(
      new Date(),
    );

      const requestedMonthValue =
  requestUrl.searchParams.get("month");

      const requestedMonth =
  requestedMonthValue &&
  /^\d{4}-\d{2}$/.test(requestedMonthValue)
    ? requestedMonthValue
    : todayKey.slice(0, 7);

const [calendarYear, calendarMonth] =
  requestedMonth.split("-").map(Number);

const calendarStartKey =
  `${requestedMonth}-01`;

const nextMonthDate =
  new Date(
    Date.UTC(
      calendarYear,
      calendarMonth,
      1,
    ),
  );

const calendarEndKey = [
  nextMonthDate.getUTCFullYear(),
  String(
    nextMonthDate.getUTCMonth() + 1,
  ).padStart(2, "0"),
  "01",
].join("-");

  const startKey =
    requestedDate ??
    shiftDateKey(
      todayKey,
      -6,
    );

  const endKey =
    requestedDate
      ? shiftDateKey(
          requestedDate,
          1,
        )
      : shiftDateKey(
          todayKey,
          1,
        );

  const startIso =
    athensMidnightToUtc(
      startKey,
    );

  const endIso =
    athensMidnightToUtc(
      endKey,
    );

  const eventsQuery =
    new URLSearchParams({
      business_id:
        `eq.${businessId}`,

      or: [
        "(",
        `card_id.eq.${card.id},`,
        `metadata->>card_token.eq.${card.public_token}`,
        ")",
      ].join(""),

      select: [
        "event_type",
        "visitor_id",
        "session_id",
        "created_at",
      ].join(","),

      order:
        "created_at.asc",
    });

  eventsQuery.append(
    "created_at",
    `gte.${startIso}`,
  );

  eventsQuery.append(
    "created_at",
    `lt.${endIso}`,
  );

  const eventsResponse =
    await supabaseRequest({
      supabaseUrl,
      supabaseSecretKey,
      path:
        `/rest/v1/analytics_events?${eventsQuery.toString()}`,
    });

  if (!eventsResponse.ok) {
    return res.status(500).json({
      error:
        "Failed to load table analytics",
    });
  }

  const events =
    await eventsResponse.json();

      const calendarStartIso =
        athensMidnightToUtc(
          calendarStartKey,
        );
      
      const calendarEndIso =
        athensMidnightToUtc(
          calendarEndKey,
        );
      
      const calendarEventsQuery =
        new URLSearchParams({
          business_id:
            `eq.${businessId}`,
      
          or: [
            "(",
            `card_id.eq.${card.id},`,
            `metadata->>card_token.eq.${card.public_token}`,
            ")",
          ].join(""),
      
          select:
            "created_at",
        });
      
      calendarEventsQuery.append(
        "created_at",
        `gte.${calendarStartIso}`,
      );
      
      calendarEventsQuery.append(
        "created_at",
        `lt.${calendarEndIso}`,
      );
      
      const calendarEventsResponse =
        await supabaseRequest({
          supabaseUrl,
          supabaseSecretKey,
          path:
            `/rest/v1/analytics_events?${calendarEventsQuery.toString()}`,
        });
      
      if (!calendarEventsResponse.ok) {
        return res.status(500).json({
          error:
            "Failed to load calendar activity",
        });
      }
      
      const calendarEvents =
        await calendarEventsResponse.json();
      
      const activityDates =
        Array.from(
          new Set(
            calendarEvents.map(
              (event: any) =>
                getAthensDateKey(
                  new Date(
                    event.created_at,
                  ),
                ),
            ),
          ),
        );

  const tapEvents =
    events.filter(
      (event: any) =>
        event.event_type ===
        "page_view",
    );

  const menuEvents =
    events.filter(
      (event: any) =>
        event.event_type ===
          "menu_open" ||
        event.event_type ===
          "menu_click",
    );

  const reviewEvents =
    events.filter(
      (event: any) =>
        event.event_type ===
          "review_open" ||
        event.event_type ===
          "review_click",
    );

  const uniqueVisitors =
    new Set(
      tapEvents
        .map(
          (event: any) =>
            event.visitor_id ||
            event.session_id,
        )
        .filter(Boolean),
    ).size;

  return res.status(200).json({
    card_id: card.id,
    activity_dates:
      activityDates,
    date:
      requestedDate,
    range: {
      start: startKey,
      end:
        requestedDate ??
        todayKey,
    },
    totals: {
      taps:
        tapEvents.length,
      menu_opens:
        menuEvents.length,
      review_clicks:
        reviewEvents.length,
      unique_visitors:
        uniqueVisitors,
    },
    live_feed: events
      .slice(-30)
      .reverse()
      .map((event: any) => ({
        event_type: event.event_type,
        created_at: event.created_at,
      })),
  });
}

    if (req.method === "PATCH") {
      const requestedCardId = requestUrl.searchParams.get("card_id");
      const currentName = requestUrl.searchParams.get("current_name")?.trim() ?? "";
      const name =
        typeof req.body?.name === "string"
          ? req.body.name.trim()
          : null;
      const isActive =
        typeof req.body?.is_active === "boolean"
          ? req.body.is_active
          : null;
      const sortOrder =
        typeof req.body?.sort_order === "number"
          ? req.body.sort_order
          : null;

      if (!requestedCardId && !currentName) {
        return res.status(400).json({ error: "Λείπει το card_id ή το τρέχον όνομα τραπεζιού" });
      }
      if (name === null && isActive === null && sortOrder === null) {
        return res.status(400).json({ error: "Δεν δόθηκαν δεδομένα" });
      }

      const allowedLandingPageIds = landingPages.map((page: { id: string }) => page.id);
      const cardLookup = new URLSearchParams({
        landing_page_id: `in.(${allowedLandingPageIds.join(",")})`,
        select: "id,name,is_active",
        limit: requestedCardId ? "1" : "2",
      });
      if (requestedCardId) cardLookup.set("id", `eq.${requestedCardId}`);
      else cardLookup.set("name", `eq.${currentName}`);

      const cardCheckResponse = await supabaseRequest({
        supabaseUrl,
        supabaseSecretKey,
        path: `/rest/v1/cards?${cardLookup.toString()}`,
      });
      if (!cardCheckResponse.ok) {
        return res.status(500).json({ error: "Απέτυχε ο έλεγχος της κάρτας" });
      }
      const matchingCards = await cardCheckResponse.json();
      if (matchingCards.length === 0) {
        return res.status(404).json({ error: "Η κάρτα δεν βρέθηκε ή δεν ανήκει σε αυτή την επιχείρηση" });
      }
      if (matchingCards.length !== 1) {
        return res.status(409).json({ error: "Υπάρχουν περισσότερες από μία κάρτες με αυτό το όνομα. Άνοιξε την κάρτα από το NFC και δοκίμασε ξανά." });
      }
      const existingCard = matchingCards[0];

      const updateResponse = await supabaseRequest({
        supabaseUrl,
        supabaseSecretKey,
        path: `/rest/v1/cards?id=eq.${encodeURIComponent(existingCard.id)}`,
        method: "PATCH",
        headers: { Prefer: "return=representation" },
        body: {
          ...(name !== null && { name }),
          ...(isActive !== null && { is_active: isActive }),
          ...(sortOrder !== null && { sort_order: sortOrder }),
          updated_at: new Date().toISOString(),
        },
      });
      if (!updateResponse.ok) {
        console.error("Card update failed:", await updateResponse.text());
        return res.status(500).json({ error: "Απέτυχε η αλλαγή της κάρτας" });
      }
      const updatedCards = await updateResponse.json();
      const syncPatch: Record<string, unknown> = {};
      if (name !== null) syncPatch.name = name;
      if (isActive !== null) syncPatch.is_active = isActive;

      if (Object.keys(syncPatch).length > 0) {
        const tableQuery = new URLSearchParams({
          business_id: `eq.${businessId}`,
          name: `eq.${existingCard.name}`,
          is_active: `eq.${existingCard.is_active}`,
          select: "id",
          order: "created_at.desc",
          limit: existingCard.is_active ? "2" : "1",
        });
        const tableLookup = await supabaseRequest({
          supabaseUrl,
          supabaseSecretKey,
          path: `/rest/v1/restaurant_tables?${tableQuery.toString()}`,
        });
        if (!tableLookup.ok) {
          await supabaseRequest({
            supabaseUrl,
            supabaseSecretKey,
            path: `/rest/v1/cards?id=eq.${encodeURIComponent(existingCard.id)}`,
            method: "PATCH",
            body: { name: existingCard.name, is_active: existingCard.is_active },
          });
          return res.status(500).json({ error: "Δεν συγχρονίστηκε η Κάτοψη. Η αλλαγή NFC αναιρέθηκε." });
        }
        const linkedTables = await tableLookup.json();
        if (linkedTables.length > 1) {
          await supabaseRequest({
            supabaseUrl,
            supabaseSecretKey,
            path: `/rest/v1/cards?id=eq.${encodeURIComponent(existingCard.id)}`,
            method: "PATCH",
            body: { name: existingCard.name, is_active: existingCard.is_active },
          });
          return res.status(409).json({ error: "Το όνομα αντιστοιχεί σε περισσότερα από ένα τραπέζια στην Κάτοψη." });
        }
        if (linkedTables.length === 1) {
          const tableUpdateQuery = new URLSearchParams({
            business_id: `eq.${businessId}`,
            id: `eq.${linkedTables[0].id}`,
          });
          const tableUpdate = await supabaseRequest({
            supabaseUrl,
            supabaseSecretKey,
            path: `/rest/v1/restaurant_tables?${tableUpdateQuery.toString()}`,
            method: "PATCH",
            headers: { Prefer: "return=representation" },
            body: syncPatch,
          });
          if (!tableUpdate.ok) {
            console.error("Restaurant table sync failed:", await tableUpdate.text());
            await supabaseRequest({
              supabaseUrl,
              supabaseSecretKey,
              path: `/rest/v1/cards?id=eq.${encodeURIComponent(existingCard.id)}`,
              method: "PATCH",
              body: { name: existingCard.name, is_active: existingCard.is_active },
            });
            return res.status(500).json({ error: "Δεν συγχρονίστηκε η Κάτοψη. Η αλλαγή NFC αναιρέθηκε." });
          }
        }
      }

      return res.status(200).json({ card: updatedCards[0] });
    }

    if (req.method === "DELETE") {
      const requestedCardId = requestUrl.searchParams.get("card_id");
      const currentName = requestUrl.searchParams.get("current_name")?.trim() ?? "";
      if (
        requestedCardId &&
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(requestedCardId)
      ) {
        return res.status(400).json({ error: "Μη έγκυρο card_id" });
      }
      if (!requestedCardId && !currentName) {
        return res.status(400).json({ error: "Λείπει το card_id ή το όνομα τραπεζιού" });
      }

      const allowedLandingPageIds = landingPages.map((page: { id: string }) => page.id);
      if (!allowedLandingPageIds.length) {
        return res.status(404).json({ error: "Το τραπέζι δεν βρέθηκε." });
      }
      const cardLookup = new URLSearchParams({
        landing_page_id: `in.(${allowedLandingPageIds.join(",")})`,
        select: "id,name,is_active",
        limit: requestedCardId ? "1" : "2",
      });
      if (requestedCardId) cardLookup.set("id", `eq.${requestedCardId}`);
      else cardLookup.set("name", `eq.${currentName}`);

      const cardLookupResponse = await supabaseRequest({
        supabaseUrl,
        supabaseSecretKey,
        path: `/rest/v1/cards?${cardLookup.toString()}`,
      });
      if (!cardLookupResponse.ok) {
        return res.status(500).json({ error: "Απέτυχε ο έλεγχος της κάρτας." });
      }
      const matchingCards = await cardLookupResponse.json();
      if (matchingCards.length === 0) {
        return res.status(404).json({ error: "Το τραπέζι δεν βρέθηκε ή δεν ανήκει σε αυτή την επιχείρηση." });
      }
      if (matchingCards.length !== 1) {
        return res.status(409).json({ error: "Υπάρχουν περισσότερες από μία κάρτες με αυτό το όνομα. Διέγραψε την κάρτα από το NFC." });
      }
      const card = matchingCards[0];

      const tableQuery = new URLSearchParams({
        business_id: `eq.${businessId}`,
        name: `eq.${card.name}`,
        is_active: `eq.${card.is_active}`,
        select: "id,is_active",
        order: "created_at.desc",
        limit: card.is_active ? "2" : "1",
      });
      const tableLookup = await supabaseRequest({
        supabaseUrl,
        supabaseSecretKey,
        path: `/rest/v1/restaurant_tables?${tableQuery.toString()}`,
      });
      if (!tableLookup.ok) {
        return res.status(500).json({ error: "Δεν ήταν δυνατή η φόρτωση του τραπεζιού από την Κάτοψη." });
      }
      const linkedTables = await tableLookup.json();
      if (linkedTables.length > 1) {
        return res.status(409).json({ error: "Το όνομα αντιστοιχεί σε περισσότερα από ένα τραπέζια στην Κάτοψη." });
      }

      const activeTableIds = linkedTables.filter((table: { is_active: boolean }) => table.is_active).map((table: { id: string }) => table.id);
      if (activeTableIds.length) {
        const deactivateQuery = new URLSearchParams({
          id: `in.(${activeTableIds.join(",")})`,
          business_id: `eq.${businessId}`,
        });
        const deactivateResponse = await supabaseRequest({
          supabaseUrl,
          supabaseSecretKey,
          path: `/rest/v1/restaurant_tables?${deactivateQuery.toString()}`,
          method: "PATCH",
          body: { is_active: false },
        });
        if (!deactivateResponse.ok) {
          return res.status(500).json({ error: "Δεν διαγράφηκε το τραπέζι από την Κάτοψη." });
        }
      }

      const deleteQuery = new URLSearchParams({
        id: `eq.${card.id}`,
        landing_page_id: `in.(${allowedLandingPageIds.join(",")})`,
        select: "id",
      });
      const deleteResponse = await supabaseRequest({
        supabaseUrl,
        supabaseSecretKey,
        path: `/rest/v1/cards?${deleteQuery.toString()}`,
        method: "DELETE",
        headers: { Prefer: "return=representation" },
      });
      if (!deleteResponse.ok) {
        if (activeTableIds.length) {
          const restoreQuery = new URLSearchParams({
            id: `in.(${activeTableIds.join(",")})`,
            business_id: `eq.${businessId}`,
          });
          await supabaseRequest({
            supabaseUrl,
            supabaseSecretKey,
            path: `/rest/v1/restaurant_tables?${restoreQuery.toString()}`,
            method: "PATCH",
            body: { is_active: true },
          });
        }
        console.error("Card deletion failed:", await deleteResponse.text());
        return res.status(500).json({ error: "Απέτυχε η διαγραφή του τραπεζιού." });
      }

      const deletedCards = await deleteResponse.json();
      if (!Array.isArray(deletedCards) || deletedCards.length !== 1 || deletedCards[0].id !== card.id) {
        return res.status(404).json({ error: "Το τραπέζι δεν βρέθηκε ή δεν ανήκει σε αυτή την επιχείρηση." });
      }
      return res.status(200).json({ success: true, deleted_id: card.id });
    }

    if (req.method === "POST") {
      if (!smartLinkLiveUrl) {
        return res.status(409).json({
          error:
            "Σύνδεσε πρώτα ένα ενεργό Smart Link project με αυτή την επιχείρηση.",
        });
      }

      if (landingPages.length === 0) {
        return res.status(409).json({
          error:
            "Η επιχείρηση δεν έχει ακόμη ενεργό Landing Page. Ολοκλήρωσε πρώτα το Smart Link setup.",
        });
      }
    
      const name =
        typeof req.body?.name === "string"
          ? req.body.name.trim()
          : "";
    
      if (!name) {
        return res.status(400).json({
          error: "Δώσε όνομα τραπεζιού",
        });
      }
    
      const publicToken = crypto.randomUUID();
    
      const createResponse =
        await supabaseRequest({
          supabaseUrl,
          supabaseSecretKey,
          path: "/rest/v1/cards",
          method: "POST",
          headers: {
            Prefer: "return=representation",
          },
          body: {
            landing_page_id: landingPages[0].id,
            name,
            card_type: "nfc",
            public_token: publicToken,
            is_active: true,
            sort_order: 0,
          },
        });
    
      if (!createResponse.ok) {
        const errorText =
          await createResponse.text();
    
        console.error(errorText);
    
        return res.status(500).json({
          error:
            "Απέτυχε η δημιουργία τραπεζιού",
        });
      }
    
      const created =
        await createResponse.json();
    
      const createdLandingPage =
        landingPages.find(
          (page: any) =>
            page.id === created[0].landing_page_id,
        ) ?? landingPages[0];

      const createdLocation =
        locations.find(
          (location: any) =>
            location.id ===
            createdLandingPage?.location_id,
        );

      return res.status(201).json({
        card: {
          ...created[0],
          landing_page_name:
            createdLandingPage?.name ?? null,
          location_name:
            createdLocation?.name ?? null,
          tracking_url:
            buildCardUrl("nfc", created[0].public_token),
        },
      });
    }

    const landingPageIds =
      landingPages.map(
        (page: { id: string }) =>
          page.id,
      );

    if (
      landingPageIds.length === 0
    ) {
      return res.status(200).json({
        cards: [],
      });
    }

    /*
     * Cards που ανήκουν στα landing pages.
     */
   const cardsQuery =
    new URLSearchParams({
      landing_page_id:
        `in.(${landingPageIds.join(",")})`,
  
      select: [
        "id",
        "landing_page_id",
        "name",
        "card_type",
        "public_token",
        "placement",
        "is_active",
        "sort_order",
        "created_at",
        "updated_at",
      ].join(","),
  
      order: "sort_order.asc",
    });

    const cardsResponse =
      await supabaseRequest({
        supabaseUrl,
        supabaseSecretKey,
        path:
          `/rest/v1/cards?${cardsQuery.toString()}`,
      });

    if (!cardsResponse.ok) {
      const errorText =
        await cardsResponse.text();

      console.error(
        "Cards query failed:",
        errorText,
      );

      return res.status(500).json({
        error: "Failed to load cards",
      });
    }

    const cards =
      await cardsResponse.json();

    const eventsQuery =
      new URLSearchParams({
        business_id: `eq.${businessId}`,

        select: [
          "event_type",
          "card_id",
          "visitor_id",
          "session_id",
          "metadata",
          "created_at",
        ].join(","),

        order: "created_at.desc",
        limit: "50",
      });
    
    const eventsResponse =
      await supabaseRequest({
        supabaseUrl,
        supabaseSecretKey,
        path:
          `/rest/v1/analytics_events?${eventsQuery.toString()}`,
      });
    
    if (!eventsResponse.ok) {
      const errorText =
        await eventsResponse.text();
    
      console.error(
        "Card analytics query failed:",
        errorText,
      );
    
      return res.status(500).json({
        error:
          "Failed to load card analytics",
      });
    }
    
    const analyticsEvents =
      await eventsResponse.json();

   const enrichedCards = cards.map(
    (card: any) => {
      const landingPage =
        landingPages.find(
          (page: any) =>
            page.id ===
            card.landing_page_id,
        );

      const location =
        locations.find(
          (item: any) =>
            item.id ===
            landingPage?.location_id,
        );
      
      const source =
        card.card_type === "qr"
          ? "qr"
          : "nfc";

      const cardEvents =
        analyticsEvents.filter(
          (event: any) =>
            event.card_id === card.id ||
            event.metadata?.card_token ===
              card.public_token,
        );
      
      const tapEvents =
        cardEvents.filter(
          (event: any) =>
            event.event_type === "page_view",
        );
      
      const menuEvents =
        cardEvents.filter(
          (event: any) =>
            event.event_type === "menu_open" ||
            event.event_type === "menu_click",
        );
      
      const reviewEvents =
        cardEvents.filter(
          (event: any) =>
            event.event_type === "review_open" ||
            event.event_type === "review_click",
        );
        
      const uniqueVisitors =
        new Set(
          tapEvents
            .map(
              (event: any) =>
                event.visitor_id ||
                event.session_id,
            )
            .filter(Boolean),
        ).size;
  
      return {
        ...card,
  
        landing_page_name:
          landingPage?.name ?? null,
  
        location_name:
          location?.name ?? null,
  
       tracking_url:
        smartLinkLiveUrl
          ? buildCardUrl(source, card.public_token)
          : null,
  
        analytics: {
          total_taps:
            tapEvents.length,
  
          menu_opens:
            menuEvents.length,
  
          review_clicks:
            reviewEvents.length,
  
          unique_visitors:
            uniqueVisitors,
  
          last_used_at:
            cardEvents[0]?.created_at ??
            null,
        },
      };
    },
  );
    return res.status(200).json({
      business_id: businessId,
      cards: enrichedCards,
    });
  } catch (error) {
    console.error(
      "Cards API error:",
      error,
    );

    return res.status(500).json({
      error:
        error instanceof Error
          ? error.message
          : String(error),
    });
  }
}
