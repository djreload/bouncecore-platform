# Seasonal Decorations

Owners and administrators with `site.manage` can use **Admin > Site & Design > Seasonal decorations** (`/admin/seasonal`).

1. Choose Christmas, Halloween, Autumn, Spring or Custom.
2. Enable decorations and select the artwork mix in Background. Adjust density, speed, size, opacity and wind. The site background has a hard cap of 14 particles on mobile and 80 on desktop. Enable **Decorate chat background** to use the same seasonal mix inside chat (at most six additional particles on mobile or 12 on desktop, with capped opacity).
3. In Header lights, enable the string lights and choose Christmas colour flash (distinct alternating colours), Smooth colour fade, Steady, Gentle twinkle or Slow chase. The colour-change interval controls seconds per colour, from 0.8 to 5 seconds. Adjust the colour swatches, spacing and brightness as needed.
4. Optionally set start/end times in UTC. Empty dates mean no date restriction. The master enable switch must remain on for the schedule to run.
5. Save changes. The current browser updates immediately; other visible pages refresh settings within 60-70 seconds or on returning to the page. Disabling the master switch removes both the background and lights.

The draft preview is not published until saved. Clearing every decoration allows lights only. Disabling lights allows a background only. **Snow blanket on bottom edges** adds static snow to the page floor, header/footer ledges and the bottom of the chat background, above its composer. **Snow depth** adjusts its height from 6 to 32 pixels. Snow blankets appear only while snowfall or snowflakes are selected. Chat decorations and snow blankets can each be disabled without changing the rest of the season.

## Performance And Accessibility

- Decorative canvas is fixed behind the content, has no pointer events and is hidden from accessibility APIs. Video, chat, forms, menus and notifications stay on their own content layers.
- Account animation/particle preferences and battery saving suppress the background. Reduced motion removes falling decorations and keeps header lights steady.
- Canvas uses a capped device-pixel ratio of 1.25, a maximum two-megapixel backing surface (600,000 pixels on mobile), and schedules at most 15 frames/second on desktop or 10 on mobile. Hidden tabs stop drawing; assets are decoded once per configuration, not per frame.
- Header bulbs are limited to the visible header width. Seasonal effects are suppressed on active game routes and transparent broadcast overlays. No livestream player lifecycle changes are involved.
- Colour changes are CSS animations of the small bulbs only, including their glow. Each bulb rotates through the entire selected palette; no per-frame JavaScript is used for the lights. Reduced motion and disabled account animations keep the original bulb colours steady.
- Chat decoration layers sit behind messages, never intercept pointer events, and do not change the message list, composer height or scroll position. Chat/preview canvases stop rendering offscreen. Snow blankets are static artwork and remain visible with reduced motion; they are not a particle simulation or accumulating DOM elements.

## Storage, Artwork And Deployment

Configuration is stored as non-secret JSON in `AppSetting` key `site.seasonal_effects`. A permission-checked Server Action validates known asset IDs, numeric bounds, UTC dates and hex colours, and writes an audit log with the update. No schema migration or new credentials are required. The public read-only `/api/site/seasonal` endpoint contains decoration settings only. Server reads are coalesced and cached for 15 seconds.

The original SVG artwork in `public/seasonal/` was created for this feature, contains no external resources and ships with the application image. No third-party artwork, cookies, tracking, remote fonts or image-hosting dependencies are added. There are no third-party attribution requirements for these assets. Rebuild the app image when changing bundled artwork; routine admin changes require no restart.

New installations start with decorations disabled and a Christmas draft preset. Existing live settings are never replaced by a deployment.
