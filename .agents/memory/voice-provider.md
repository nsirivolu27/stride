---
name: ElevenLabs permissions
description: Restricted-permission ElevenLabs connections can support speech without voice-list access
---

An ElevenLabs connection can support speech generation and transcription while denying voice-list access.

**Why:** The connected key denied the `voices_read` permission, while both synthesis with a stock voice and speech transcription succeeded.

**How to apply:** Do not interpret a denied voice-list request as a broken connection or unavailable speech. Test the capability actually needed and report the specific missing permission only if it blocks that capability.
