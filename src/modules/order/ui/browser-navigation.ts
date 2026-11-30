/**
 * Full-page navigation that keeps the order history in the back stack
 * (legacy `history.push`). The cart is a PWA Studio page behind the edge
 * (the mini cart links to it with plain anchors), so a client-side router
 * push would not reach it.
 */
export function navigateBrowser(url: string): void {
  window.location.assign(url);
}
