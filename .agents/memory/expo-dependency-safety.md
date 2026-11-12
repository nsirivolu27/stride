---
name: Expo dependency safety
description: Package release-age restrictions can prevent the SDK's recommended patches from installing
---

Do not bypass the package safety waiting period to make Expo dependency checks green.

**Why:** During the initial build, Expo's compatibility recommendations included patches newer than the permitted package age, so `expo install --fix` was blocked despite the installed SDK successfully exporting all platforms.

**How to apply:** Preserve the working baseline, report unresolved compatibility warnings separately from successful typechecks and exports, and retry recommended versions once permitted. An export is not proof of real-device compatibility or permission behavior.
