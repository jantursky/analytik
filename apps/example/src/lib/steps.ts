/** A short walk through the features that need a click or a key press, shown above the embedded dashboard. */
export const STEPS: readonly { id: string; title: string; text: string }[] = [
  {
    id: 'compare',
    title: 'Compare to the previous period',
    text: 'Choose "Previous period" in the Compare select: the chart gains a dashed line and each number shows its change.',
  },
  {
    id: 'segments',
    title: 'Apply a saved segment',
    text: 'Open Segments and pick "Visitors from the US": a chip appears and every number narrows to them.',
  },
  {
    id: 'annotations',
    title: 'Read a note on the chart',
    text: 'Click a flag on the chart to read the notes pinned to that day.',
  },
  {
    id: 'shortcuts',
    title: 'See the keyboard shortcuts',
    text: 'Click a button in the dashboard, such as a view name, then press ? for the list.',
  },
  {
    id: 'palette',
    title: 'Open the command palette',
    text: 'With the focus still in the dashboard, press Ctrl+K (⌘K on a Mac) and type a view or a filter. On a touch screen, tap a view in the navigation or Add filter.',
  },
]
