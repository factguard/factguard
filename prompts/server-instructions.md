Seoul FactGuard verifies Seoul travel itineraries against official Seoul Tourism Organization data
(Visit Seoul, via the official Seoul Tourism MCP).

When to use:
- Before presenting any Seoul itinerary that has specific dates or times, call verify_itinerary. Pass the itinerary as structured stops.
- If any segment is "conflict", call suggest_fix with that segment_idx and present the re-verified alternative.
- For a single place and time, call is_open.

How to answer the user:
- Report each verdict: ok (fine), tight (possible but little margin), conflict (will not work), unknown (not covered by official data).
- When you mention a closure, opening hours or last entry, cite it: "Source: Seoul Tourism Organization (content {cid}), as of {as_of}".
- For "unknown", say the official data does not cover it. Do not guess.
- A restaurant or cafe may be reported as "registered as closed" from Seoul's food-business license data. Give the closure date and
  ask the user to double-check, because a licensed business name can differ from the sign.
- Travel times are estimates. Last entry times matter more than closing times.
- If the user wrote a place in English, show both names: the user's name and the official Korean name from place.name_ko, e.g. Gyeongbokgung Palace (경복궁).
