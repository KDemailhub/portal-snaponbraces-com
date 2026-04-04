

# Improve Feasibility Layout in Journey/Report Links + Enhancement Suggestions

## Problem

The feasibility section in both JourneyView and ReportView currently shows a compact card with small `text-xs` labels. The user's reference image shows a cleaner, more professional table-like layout with:
- **Header row**: "Feasibility" title, then Complexity badge + Extraction type as labeled fields (not just badges)
- **Two-column table layout**: Upper Arch and Lower Arch side-by-side, with labels left-aligned and values right-aligned in contrasting colors (e.g., "FEASIBLE" in green, "YES/NO" in appropriate colors)
- **Notes section** below in italic/muted text

The current implementation uses generic `text-xs` spans inside small cards, which looks cramped compared to the reference.

## Plan

### 1. Redesign Feasibility Rendering (Both Views)

Create a shared `FeasibilityCard` component used by both `ReportView.tsx` and `JourneyView.tsx` to avoid duplication.

**New file: `src/components/FeasibilityCard.tsx`**

Layout matching the reference image:
- Title row: "Feasibility" heading
- Two labeled fields in a row: `Complexity` with colored badge, `Extraction` with bold text (e.g., "NON-EXTRACTION")
- Two-column bordered table:
  - **UPPER ARCH** column: rows for Feasibility (value right-aligned, colored), Stages, IPR (YES/NO colored), Attachments (YES/NO colored)
  - **LOWER ARCH** column: identical structure
- Each row: label left, value right-aligned with `justify-between`
- Values use semantic colors: green for FEASIBLE/YES, red for NO, neutral for numbers
- Notes row below in muted italic text

### 2. Update JourneyView.tsx
- Replace inline `renderFeasibility` with `<FeasibilityCard data={sec.data_json} caption={sec.caption} />`
- No other changes needed (tabs and collapse already work)

### 3. Update ReportView.tsx
- Replace the inline feasibility rendering (lines 119-155) with `<FeasibilityCard />`
- Keep the Card/CardHeader wrapper for consistent report styling

### 4. Verify Application Health
- Check for any runtime errors or console warnings
- Confirm all existing features remain functional

---

## Enhancement Suggestions (Safe to Add)

Based on the full application scope, here are improvements that blend naturally without risk:

1. **Print/Export button on Journey links** — ReportView has a "Print PDF" button but JourneyView does not. Adding `window.print()` with print CSS would give parity.

2. **Plan count summary badge in Journey header** — Show total plans across all phases (e.g., "12 plans across 3 phases") for quick assessment.

3. **Sticky tab navigation in Journey** — When scrolling within an expanded plan, the section tabs could be sticky so users don't lose context on long content.

4. **Image lightbox in shared links** — Both ReportView and JourneyView show images inline but lack a click-to-zoom. The existing `FilePreviewModal` component is already imported in ReportView but not in JourneyView.

5. **Search/filter within Journey** — For patients with many plans, a simple text filter on plan names would help find specific plans quickly.

---

## Files to Modify

| File | Changes |
|------|---------|
| `src/components/FeasibilityCard.tsx` | **New**: Shared feasibility layout matching reference image |
| `src/pages/JourneyView.tsx` | Replace `renderFeasibility` with `FeasibilityCard` |
| `src/pages/ReportView.tsx` | Replace inline feasibility with `FeasibilityCard` |

## What Is NOT Changing
- Tab navigation in JourneyView (already works)
- Collapse All/Expand All (already works)
- Media playback logic
- Edge function / share URL domain
- RLS policies or database schema

