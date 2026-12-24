# Architecture notes and decisions

## Where the design changed during implementation

- **Feedback guard rule.** The plan said: suspect when overlays cover > 85% of a display while mean luma is not near black. A live run showed that a dark-themed page trips that rule (high coverage, normal luma) and the engine faulted. The guard now compares the frame with the last frame captured with no overlays on screen: suspect when overlays cover > 85% of the display and mean luma drops by at least 16 to 16 or lower, within 8 frames of overlays first appearing. A screen that was already near black, or content that fades to black later, is not flagged. After the change, both displays stayed in `running` with overlays on in a live run.
- **Capture-ready handshake.** The hidden capture page could miss the first `capture:start` message when it arrived before the page had registered its listeners. The capture page now sends `capture:ready` after registering, and `CaptureCoordinator` waits for it (with a 4 s fallback) before sending `capture:start`.
- **Serialized stream start.** Chromium on Windows can leave a desktop `getUserMedia` call pending when a second one starts at the same time. The capture page now starts streams one after another.
- **Startup grace for the capture watchdog.** First load of the hidden capture window and `getUserMedia` can take longer than 1.5 s. The watchdog now waits up to 6 s for `capture:started`; after that the strict 1.5 s frame/heartbeat watchdog applies.
- **Smoke flag.** `PSEUDO_OLED_SMOKE_MS` enables a development-only live smoke run (enable, log state/metrics, stop, quit). It does nothing unless set.

## Known limits found in the first live run

- Analysis ran at about 14 fps at 640 px longest edge on this laptop, with worker processing p50 about 70 ms and p95 about 95 ms (worker time includes drawing the frame to a canvas and reading pixels back). The target of 30–60 fps is not met yet. The adaptive backoff lowered the rate to 10–14 fps as designed.
- Reported memory (sum of working sets of all PseudoOLED processes) was about 1.0–1.1 GB in dev mode (`electron .` from `out/`). Not yet measured for a packaged build or over 30 minutes.
- The dashboard window uses content protection, so normal screen-capture tools (including screenshot tools) show what is behind it instead of the window itself. That is expected, but it makes screenshot-based UI checks impossible; UI state was checked through the accessibility tree instead.
