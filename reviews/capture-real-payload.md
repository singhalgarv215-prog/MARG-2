# Capture one real grounding payload for offline calibration

This is calibration, not a provider call from the test suite. Do not share a response containing private information.

1. In the browser, open MARG, press **F12** (or **Option–Command–I** on macOS), choose **Network**, then send one harmless research request.
2. Select the completed Worker request, open its **Response** tab, and use **Copy response**. Save that text locally as `gemini-response.json`; do not paste keys, request headers or cookies.
3. If the response does not contain a complete `[[MARG_REPORT]]` block, copy only that report JSON from the saved chat into a second local file such as `report.json`.
4. In Terminal, run `node scripts/check-real-payload.cjs /path/to/gemini-response.json /path/to/report.json` (omit the second path when the response contains the report). Review the printed sources, grounding segments and match types; the script performs no network request.

The helper strips URL query strings and redacts common credential forms before printing. Still use only a harmless test request and keep the raw response file private.
