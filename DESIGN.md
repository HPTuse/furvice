# DESIGN.md — Human-First UI & Anti-AI Slop Guidelines

## 1. Core Philosophy
Build an intentional, editorial, and human-crafted interface. Avoid the statistical average of generic SaaS templates. Every element must earn its space; remove decorative filler.

## 2. Strictly Banned ("AI Slop" Tropes)
Do NOT use any of the following unless explicitly requested:
- **Colors:** Purple/indigo/violet gradients, glowing background blobs, neon accents, or gradient-filled hero text.
- **Surfaces:** Glassmorphism (`backdrop-filter: blur`), heavy drop shadows, or wrapping every piece of text inside a bordered/shaded card.
- **Components:** Floating "eyebrow" pill badges above headlines, pulsing status dots, `01 / 02 / 03` numbered step badges, or Lucide icons trapped inside rounded tinted squares.
- **Typography:** Default `Inter` or `Roboto` for everything, emojis in headings or bullet points.
- **Copywriting:** Marketing clichés ("10x your workflow", "It's not just X, it's Y", "Unleash", "Elevate", "Seamless", "Next-gen").

## 3. Color System (Restrained & High-Contrast)
Use a strict 3-role palette. Keep 90% of the viewport neutral:
- **Canvas Background:** `#FAF9F6` (Warm Alabaster) or `#FFFFFF` (Pure White)
- **Primary Ink (Text):** `#141413` (Deep Charcoal — never pure `#000000`)
- **Muted Ink (Secondary):** `#57534E` (Warm Stone)
- **Borders / Dividers:** `#E7E5E4` (`1px solid`)
- **Single Brand Accent:** `#1D4ED8` (Cobalt) or `#C2410C` (Terracotta) — use ONLY for primary buttons and active links.

## 4. Typography & Hierarchy
Pair two distinct fonts to create editorial contrast:
- **Headings:** `'Newsreader'`, `'Instrument Serif'`, or `'Fraunces'` (Tight tracking: `-0.02em`, line-height: `1.1`).
- **Body & UI:** `'Plus Jakarta Sans'` or `'Geist'` (Line-height: `1.6`, max measure: `65ch` for readability).
- **Scale:** Rely on dramatic size and weight contrast rather than colored boxes to separate sections.

## 5. Layout, Spacing & Geometry
- **Break Symmetry:** Never stack multiple 3-column card grids back-to-back. Alternate between single-column editorial blocks, asymmetric 2-column splits (`40% / 60%`), and clean borderless lists separated by `1px` rules.
- **Sharp Geometry:** Use `0px` to `4px` border radius (`rounded-none` or `rounded-sm`). Avoid `rounded-2xl` or pill shapes except on small tags.
- **Whitespace:** Use generous vertical section padding (`96px` to `128px`) so the layout breathes.

## 6. Copy & Media Rules
- **Specific Copy:** Write direct, plain-English headlines that state what the product actually does.
- **Authentic Visuals:** Use clean product screenshots, real photography, or crisp SVG diagrams—never generic 3D illustrations or abstract stock art.
