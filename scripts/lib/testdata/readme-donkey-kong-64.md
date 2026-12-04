<p align="center">
  <img src="assets/icon_256.png" alt="Donkey Kong 64: Recompiled for Android" width="160">
</p>

<h1 align="center">Donkey Kong 64: Recompiled — Android</h1>

<p align="center">
  <b>Donkey Kong 64, statically recompiled, running natively on Android - with touch buttons, full controller support and RetroArch shaders.</b>
</p>

<p align="center">
  <a href="https://github.com/almost-drowned-rat/Donkey-Kong-64-Recompiled-Android/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/almost-drowned-rat/Donkey-Kong-64-Recompiled-Android?label=release"></a>
  <img alt="Android" src="https://img.shields.io/badge/platform-Android-3DDC84">
  <a href="LICENSE"><img alt="GPL-3.0" src="https://img.shields.io/badge/licence-GPL--3.0-blue"></a>
</p>

<p align="center">
  <a href="#highlights">Highlights</a> ·
  <a href="#play-in-three-steps">Play in three steps</a> ·
  <a href="#install">Install</a> ·
  <a href="#menu">Menu</a> ·
  <a href="#known-issues">Known issues</a> ·
  <a href="#building">Building</a> ·
  <a href="#credits-and-license">Credits</a>
</p>

The Android version of [Donkey Kong 64: Recompiled](https://github.com/Rainchus/Donkey-Kong-64-Recompiled) by
Rainchus, Ballaam, Killklli, Green Bean and UmedMuzl: the game, statically recompiled, running natively on Android
with touch buttons, full controller support and RetroArch shaders. Made for Android handhelds with a built-in
controller and for phones. Tested on the **AYN Odin 2 Portal** (Snapdragon 8 Gen 2, 1920×1080, Android 13).

This repository is a fork of the main project: branch `main` follows upstream, branch `android` (the default) is
the Android port. It started from [deivid22srk/dk64-recomp-android](https://github.com/deivid22srk/dk64-recomp-android),
the first Android port. The desktop README of the main project is kept as [README-UPSTREAM.md](README-UPSTREAM.md).

> ⚠️ **No game files.** The app contains only this project's code. You need your own legally obtained ROM of
> **Donkey Kong 64 (USA)**, sha1 `cf806ff2603640a748fca5026ded28802f1f4a50`.

> **AI disclosure:** the changes in this Android version were made with AI assistance (Claude Code) - see
> [AI assistance](#ai-assistance).

## Highlights

| | | |
|---|---|---|
| 🎮 | **Controller and touch** | - controllers work out of the box<br>- built-in handheld controls or a Bluetooth / USB pad<br>- touch buttons in the N64 layout<br>- **Automatic** hides them while a controller is used, a touch brings them back<br>- touch buttons moved, resized and switched one by one<br>- gyro and mouse |
| 📋 | **One menu for everything** | - **Back** opens it over the game<br>- the game's settings and the Android ones together<br>- sections on the left, settings as cards on the right<br>- controller or touch<br>- in the game's colour (orange, as its start screen) |
| 🧩 | **Mods** | - Manage mods<br>- **Find mods**: the mods of dk64recomp.com with their pictures<br>- installed with one tap<br>- the app uses the internet only for this<br>- **Install / switch mods (restart)** from the game |
| 📺 | **RetroArch shaders** | - librashader<br>- import any slang shader pack (.zip)<br>- presets by folder, parameters kept per preset<br>- **Shader Resolution**: Original (240 lines), 2x or Full |
| 🔧 | **GPU driver** | - Turnip drivers on Snapdragon (Adreno)<br>- **Install driver (.zip)**<br>- or the system driver |
| 🖼️ | **Graphics** | - picture, quality and frame rate<br>- FPS readout<br>- always full screen |
| ⚙️ | **Game options** | - Story Skip<br>- Lightning Flash Frequency<br>- Enable Multiplayer<br>- camera type, sensitivity and invert options |
| 💾 | **Updates** | - install over the previous version<br>- saves are kept<br>- automatic through Obtainium<br>- its own app ID, next to other DK64 apps |

## Play in three steps

1. **Download** the `.apk` from the [latest release](https://github.com/almost-drowned-rat/Donkey-Kong-64-Recompiled-Android/releases/latest) and install it.
2. **Start DK64 Recompiled, choose Load ROM** and pick your own ROM of Donkey Kong 64 (USA) - it is checked and copied into the app.
3. **Play** - the game starts; **Back** opens the menu.

## Install

1. Download the `.apk` from the [Releases](../../releases) page and open it on the device (allow installing apps
   from your browser or file manager when Android asks).
2. Start **DK64 Recompiled** and choose **Load ROM**: Android's file picker opens; pick your ROM. It is checked,
   copied into the app and the game starts.

Updates install over the previous version and keep your saves. To get them automatically, add this repository to
[Obtainium](https://github.com/ImranR98/Obtainium) (`https://github.com/almost-drowned-rat/Donkey-Kong-64-Recompiled-Android`).

| | |
|---|---|
| System | Android 8.0 or newer, 64-bit (arm64) |
| Graphics | a GPU with Vulkan |
| Game | your own ROM of Donkey Kong 64 (USA) |
| App ID | `io.github.almostdrownedrat.dk64` — it installs next to other DK64 apps |

## Controls

- **Controller**: works out of the box (built-in handheld controls or a Bluetooth / USB pad); set it up in the
  game's settings (Controls).
- **Touch buttons** (N64 layout: stick, A, B, Z, L, R, START, C buttons; D-pad hidden by default). **Automatic**
  hides them while a controller is used and a touch brings them back; **Always** and **Off** are the other modes.
- **Back** (the back gesture, the system bar's back button or a handheld's own Back key) opens the menu over the
  game; Back again closes it.

## Menu

One menu for everything — the game's settings and the Android ones — laid out the same in all of these N64 Android
ports: the sections in a column on the left, the settings as cards on the right, grouped under headings and marked
in the game's colour (orange, as its start screen).

- **Controller**: D-pad / stick move, **A** select (on a value **A** takes it, left / right change it, **A** or **B**
  lets go), **B** one level back (from the section column it closes the menu), **Y** back to the default,
  **L / R** the section. The hints are at the bottom right.
- **Touch**: tap a card, swipe to scroll; on a value a tap on its left third steps back, on the rest forward.

The sections:

- **General** — Back to game, Exit game; Story Skip, Lightning Flash Frequency, Enable Multiplayer; Background
  Input Mode
- **Camera** — camera type and sensitivity; the invert options
- **Graphics** — picture, quality, frame rate (with the FPS readout) and the GPU driver; graphics changes are
  applied with **Apply** at the bottom
- **Shaders**, **Audio**
- **Controls** — Button mapping, deadzone, rumble; gyro and mouse; the touch buttons (mode, move and resize, size,
  single buttons, opacity, stick sensitivity, reset)
- **Mods** — Manage mods and Find mods (before the game starts): Find mods lists the mods of
  [dk64recomp.com](https://dk64recomp.com/mods.html) with their pictures and installs them with one tap (the app
  uses the internet only for this). In the game, **Install / switch mods (restart)**
  restarts the app to the start screen, where mods are installed and turned on or off.

Always full screen.

### Shaders and GPU driver

- **Shaders** — RetroArch shaders (librashader). None are shipped: **Import shader pack (.zip)** takes a slang
  shader pack such as [libretro/slang-shaders](https://github.com/libretro/slang-shaders)' "Download ZIP"; pick a
  preset by folder and change its parameters (kept per preset). **Shader Resolution**: **Original** (the N64's
  240 lines, as in RetroArch — the look the shaders were made for and by far the lightest), **2x** or **Full**.
- **Graphics > Driver > GPU Driver (Turnip)** — pick one of the installed drivers, **Install driver (.zip)** or
  **Use system driver**; the app restarts.

## Known issues

- **Use Turnip on Snapdragon (Adreno) GPUs.** With Turnip the game draws the whole frame at once, which keeps
  water, fire and close geometry right. With the system driver, water can vanish in rectangles and triangles can
  flicker or blow up (RT64 reads the depth buffer it draws to, and Adreno's tiles see stale values); a fix for the
  system driver is still open.
- With the system driver, Android's screen recording can make the GPU hang after a moment.

Report problems on this repository's [Issues](../../issues) page, with the device, Android version and GPU driver.

## Building

On Linux: generate the game code from your own ROM as described in [README-UPSTREAM.md](README-UPSTREAM.md)
(N64Recomp, RSPRecomp, the MIPS patches), build `lib/rt64/src/tools/file_to_c` for the host, apply the patches in
[android/patches](android/patches) to the submodules (`git -C <submodule> apply`), then build the APK with
`./gradlew assembleRelease -PHOST_FILE_TO_C=<path to file_to_c>` in `android/` (NDK, JDK 21). The CI steps are in
[.github/workflows/build.yml](.github/workflows/build.yml); the build architecture is described in
[DESIGN.md](DESIGN.md) and the Turnip integration in [docs/DRIVER-VULKAN.md](docs/DRIVER-VULKAN.md).

## AI assistance

The changes in this Android version were made with AI assistance ([Claude Code](https://claude.com/claude-code)).
Planning, testing on the device and the decision what gets released are by the repository owner. Use at your own
risk. This applies only to this version's own changes, not to the code of the original projects.

## Credits and license

Android:
- [deivid22srk/dk64-recomp-android](https://github.com/deivid22srk/dk64-recomp-android) — the Android port this
  version is based on (NDK build, SDLActivity integration, SAF file bridge, libadrenotools / Turnip, lifecycle)
- [thorskin6657-sudo/dk64-recomp-android](https://github.com/thorskin6657-sudo/dk64-recomp-android) — reference
  for the separate app identity
- [GreenNaugahyde/ZeldaWWHDRecompAndroid](https://github.com/GreenNaugahyde/ZeldaWWHDRecompAndroid) — full-screen
  approach (`hideSystemBars`, MPL-2.0)
- [librashader](https://github.com/SnowflakePowered/librashader) — RetroArch shaders (MPL-2.0 / GPL-3.0)

Game and runtime:
- [Rainchus/Donkey-Kong-64-Recompiled](https://github.com/Rainchus/Donkey-Kong-64-Recompiled) — DK64: Recompiled
  by Rainchus, Ballaam, Killklli, Green Bean and UmedMuzl (see [README-UPSTREAM.md](README-UPSTREAM.md))
- [N64Recomp](https://github.com/N64Recomp/N64Recomp) and [N64ModernRuntime](https://github.com/N64Recomp/N64ModernRuntime)
  by Mr-Wiseguy, [RecompFrontend](https://github.com/N64Recomp/RecompFrontend) (UI design by thecozies)
- [RT64](https://github.com/rt64/rt64) by Dario (DarioSamo), with [plume](https://github.com/renderbag/plume)
- [Donkey Kong 64 decompilation](https://gitlab.com/dk64_decomp/dk64) — headers and ROM tools
- [libadrenotools](https://github.com/bylaws/libadrenotools) by bylaws — custom Vulkan drivers
- [SDL2](https://www.libsdl.org/), [RmlUi](https://github.com/mikke89/RmlUi), [lunasvg](https://github.com/sammycage/lunasvg),
  [zstd](https://github.com/facebook/zstd) and the other libraries in the submodules

License: GPL-3.0, see [LICENSE](LICENSE) / [COPYING](COPYING). The source code of all changes is in this repository.

*Fan project, not affiliated with Nintendo or Rare. Donkey Kong 64 is © Nintendo / Rare.*
