export function shouldParkLiveVideoForNavigation(
  event: Pick<MouseEvent, "button" | "defaultPrevented" | "altKey" | "ctrlKey" | "metaKey" | "shiftKey">,
  link: Pick<HTMLAnchorElement, "href" | "target" | "hasAttribute">,
  currentHref: string
) {
  if (
    event.defaultPrevented || event.button !== 0 ||
    event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
    (link.target && link.target.toLowerCase() !== "_self") || link.hasAttribute("download")
  ) {
    return false;
  }

  try {
    const currentUrl = new URL(currentHref);
    const targetUrl = new URL(link.href, currentUrl);

    return targetUrl.origin === currentUrl.origin &&
      targetUrl.pathname !== "/live" && !targetUrl.pathname.startsWith("/live/");
  } catch {
    return false;
  }
}
