# Plan: Modernize Multi-SKU Comparator Cards

Redesign the Comparator cards to be larger, more visual, and easier to read values, as requested.

## User Review Required

> [!IMPORTANT]
> The current layout supports up to 5 SKUs side-by-side. Larger cards might require horizontal scrolling on smaller screens or wrapping to multiple rows. I will prioritize a grid that adapts to maintain readability.

## Proposed Changes

### UI & UX Improvements
- **Card Sizing**: Increase card height and width constraints to allow for clearer information hierarchy.
- **Visual Hierarchy**:
  - Make the **SKU/Title** more prominent with larger typography.
  - Elevate the **Price** and **IPI** metrics using high-contrast visual blocks.
  - Enhance the **Reverse Engineering** section with better spacing and semantic colors.
- **Interactive Feedback**:
  - Improve the "Add SKU" button to be more inviting.
  - Better status indicators for "Searching", "Simulating", and "Results Found".
- **Data Visualization**:
  - Use larger font sizes for identified savings.
  - Make the "Risk" indicator more visual (e.g., colored badges instead of just icons).
- **Comparison Table**: Refresh the table design to match the new card aesthetic.

## Technical Details

### Components
- `src/components/ComparadorSkus.tsx`:
  - Modify the `slots` grid layout (change `xl:grid-cols-5` to `xl:grid-cols-3` or `2` if needed for "larger" feel, or adjust card padding/internal spacing).
  - Update the internal card structure:
    - Larger `h-32` image thumbnails.
    - `text-lg` or `text-xl` for primary prices.
    - More whitespace between functional blocks (Search -> Product Info -> Simulation).
  - Enhance `SimResult` display with larger metrics.

### Styling
- Use `shadcn` and `Tailwind` utility classes for consistent shadows, rounded corners (`rounded-xl`), and borders.
- Apply `glassmorphism` effects (as per memory) to the comparison table and main cards.
