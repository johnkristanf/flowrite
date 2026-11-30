---
name: Flowrite
description: Voice-first writing folio built on crisp white paper and cobalt blue-500 action focus.
world: "transcript-folio"
colors:
  cobalt-signal: "#3B82F6"
  cobalt-ink: "#2563EB"
  bond-white: "#FFFFFF"
  slate-ink: "#0F172A"
  slate-muted: "#475569"
  slate-placeholder: "#94A3B8"
  ice-tint: "#EFF6FF"
  rule-hairline: "#E2E8F0"
  rule-subtle: "#F1F5F9"
  crimson-alert: "#DC2626"
  crimson-tint: "#FEF2F2"
typography:
  title:
    fontFamily: "System"
    fontSize: "20px"
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: "-0.02em"
  body:
    fontFamily: "System"
    fontSize: "18px"
    fontWeight: 400
    lineHeight: 1.56
  label:
    fontFamily: "System"
    fontSize: "11px"
    fontWeight: 700
    letterSpacing: "0.05em"
rounded:
  stamp: "6px"
  secondary: "10px"
  sheet: "20px"
  pill: "999px"
spacing:
  tight: "10px"
  gutter: "20px"
  dock-pad: "16px"
components:
  button-primary:
    backgroundColor: "{colors.cobalt-signal}"
    textColor: "{colors.bond-white}"
    rounded: "{rounded.pill}"
    padding: "14px 20px"
    height: "48px"
  button-secondary:
    backgroundColor: "{colors.bond-white}"
    textColor: "{colors.slate-ink}"
    rounded: "{rounded.secondary}"
    padding: "12px 14px"
    height: "44px"
  stamp-status:
    backgroundColor: "{colors.ice-tint}"
    textColor: "{colors.cobalt-ink}"
    rounded: "{rounded.stamp}"
    padding: "5px 10px"
---

# Design System: Flowrite

## Overview

**Creative North Star: "The Transcript Folio"**

Spoken words land on a quiet white bond sheet where timing metadata and editable prose share one uncluttered frame. No dark audio-recorder waveforms, no chat bubbles, no ornamental gradients—the user's own transcript holds the viewport while controls stay pinned to predictable edges.

**Key Characteristics:**
- Pure white bond paper surface paired with dark slate ink for high readability outdoors or at a desk.
- Cobalt `blue-500` reserved exclusively for the live recording/verbatim state and primary capture CTA.
- Hairline slate rules separating header, tabular metadata, full-bleed canvas, and bottom dock.

## Colors

Monochrome bond-and-slate base punctuated by a single cobalt voice accent and red upload-error state.

### Primary
- **Cobalt Signal**: Used strictly for the primary capture CTA pill, stop action, text caret/selection highlight, and error recovery focus.
- **Cobalt Ink**: Darker cobalt for small uppercase status stamps and interactive text actions (`Recent`, `Done`) over ice or white surfaces to maintain ≥4.5:1 text contrast.
- **Ice Tint**: Soft blue wash behind active recording or verbatim status stamps.

### Neutral
- **Bond White**: Full-bleed canvas ground, dock surface, and sheet surface.
- **Slate Ink**: Primary brand header, editable transcript prose, and secondary action labels.
- **Slate Muted**: Tabular word counts, duration stamps, and sub-metadata.
- **Slate Placeholder**: Idle transcript prompt copy.
- **Rule Hairline / Subtle**: 1px/hairline dividers framing the metadata strip, dock, and sheet list rows.

**The Single-Accent Rule.** Cobalt blue appears on <10% of the viewport—only on active status stamps, links, cursor selection, and the primary capture pill.

## Typography

**Display Font:** Platform System Sans (SF Pro on iOS, Roboto on Android, system-ui on Web)
**Body Font:** Platform System Sans

**Character:** Native clarity with `tabular-nums` on every clock, capture index, and word count so live timers never jitter horizontally.

### Hierarchy
- **Title** (700 weight, 20px, -0.02em tracking): App wordmark (`Flowrite`) in the top bar.
- **Body** (400 weight, 18px, 28px line-height): Editable transcript prose filling the open canvas.
- **Label** (700 weight, 11px, 0.05em tracking, uppercase): Status stamps (`READY`, `REC · MM:SS`, `VERBATIM · MM:SS`, `UPLOAD FAILED`) and sheet row states (`SAVED`, `RETRY`, `PENDING`).

## Layout

Single-column vertical folio anchored by safe-area insets: a 20px horizontal gutter throughout, top header + ruled metadata strip pinned above a scrollable full-bleed `TextInput`, and a persistent bottom action dock (`Copy` | Primary Capture | `Clear`) lifted by `KeyboardAvoidingView`.

## Elevation & Depth

Flat-by-default paper surface. Depth comes strictly from hairline borders (`StyleSheet.hairlineWidth`), subtle fills (`Ice Tint`, `Rule Subtle`), and a translucent backdrop (`rgba(0,0,0,0.3)`) beneath the bottom Recent Captures sheet—no drop shadows or blur effects.

**The Flat Folio Rule.** Rest surfaces stay unshadowed; containment uses hairline rules rather than card elevation.

## Shapes

- **Primary Capture & Recording Controls** (`999px` pill): Full-capsule buttons signaling direct voice actions (`Tap to Record`, `Pause`, `Stop & Transcribe`, `Retry Upload`).
- **Secondary Dock Actions** (`10px` radius): Crisp 1px bordered utility keys (`Copy`, `Clear`) flanking the central pill.
- **Status Stamps** (`6px` radius): Compact rounded rectangular badges in the top right.
- **Bottom Sheet** (`20px` top radius): Rounded top corners with a 36x4 drag handle bar.

## Components

### Buttons
- **Shape:** Full pill (`999px`) for voice lifecycle CTAs; soft rectangle (`10px`) for utility buttons.
- **Primary:** Cobalt Signal fill with crisp white 700-weight label, minimum 48px height.
- **Secondary:** Bond White fill, 1px hairline rule border, Slate Ink 600-weight label, minimum 44px height.

### Inputs / Fields
- **Style:** Borderless full-bleed multiline editor directly on Bond White, 18px ink prose, Cobalt Signal caret/selection tint.

### Recent Captures Sheet
- **Style:** Bottom overlay sheet (`maxHeight: 65%`), hairline-separated rows showing tabular duration/word count, explicit status text (`SAVED`/`RETRY`/`PENDING`), and 2-line transcript preview.

## Do's and Don'ts

### Do:
- **Do** keep `original_transcript` inspectable/unoverwritten on drafts and let users edit transcribed text immediately.
- **Do** preserve failed local audio URIs so `Retry Upload` can re-send without re-recording.
- **Do** maintain ≥44pt/48dp touch targets and `tabular-nums` on all timers and counters.

### Don't:
- **Don't** add gradients, glow halos, dark waveform backgrounds, or AI chat chrome to the recording studio.
- **Don't** replace crisp native labels (`SAVED`, `RETRY`) with Unicode glyphs or emoji stand-ins.
- **Don't** add secondary accent colors beyond Cobalt Signal and Crimson Alert error states.
