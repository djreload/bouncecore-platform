# Manual Restream Destinations

Admin -> Stream provides two independent destinations: Destination 1 is YouTube and Destination 2 is Facebook. Each accepts a server URL and a stream key. RTMPS is recommended for encryption. No Google or Meta app, OAuth login, Page ID, or API approval is required.

1. In YouTube Studio, open Create -> Go live -> Stream. In Facebook Live Producer, select the destination Page or profile and streaming software.
2. Set the title, description, audience, and visibility on the destination platform. Bouncecore does not create or publish broadcasts through either platform's API.
3. Copy that platform's server URL and key into its destination in Admin -> Stream. The URL and key are separate fields.
4. Enable the destination and save. Leaving a previously saved key blank preserves it. Keys are never sent back to the admin form after saving.
5. The relay picks up the saved destination automatically when the primary DJ feed is live, including when saved during an existing stream. Changes affect only that destination.
6. Enable the destination platform's automatic-start option if it offers one. Otherwise, wait for its preview and press Go live there. A received preview does not necessarily mean the platform has published the broadcast.

Both destinations follow the primary DJ handover. Disable a destination before clearing its key. Existing manual keys are preserved by this change; old OAuth records are ignored, and the former connection/callback endpoints are removed.

To verify, start a local DJ stream, check each destination's preview and public broadcast, then disconnect the primary DJ with a second DJ connected and confirm both destinations follow the new primary feed. Do not rotate keys or restart media containers during an active show.
