/** Keep the overlapping edge inside the clear space around each merchant mark. */
export function merchantBadgeLayout(size: number) {
  const inset = Math.round(size * 0.16);
  return {
    artworkSize: size - 2 * inset,
    overlap: inset,
    initialSize: Math.round(size * 0.54),
  };
}
