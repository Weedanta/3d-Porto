/**
 * Full screen the way video apps do it: one tap hides the browser bars and turns the picture sideways, another tap
 * goes back. iPhones allow neither for a web page, so there the caller asks the visitor to turn the phone.
 */
type Root = HTMLElement & { webkitRequestFullscreen?: () => Promise<void> | void };
type Doc = Document & { webkitFullscreenElement?: Element | null; webkitExitFullscreen?: () => Promise<void> | void };
type Lockable = ScreenOrientation & { lock?: (o: string) => Promise<void> };

const doc = () => document as Doc;
export const isFullscreen = () => !!(doc().fullscreenElement ?? doc().webkitFullscreenElement);

/** `on`/`off`, or `unsupported` where a page cannot fill the screen by itself. */
export async function toggleFullscreen(): Promise<'on' | 'off' | 'unsupported'> {
  if (isFullscreen()) {
    // Leaving also lets go of the orientation.
    await (doc().exitFullscreen ?? doc().webkitExitFullscreen)?.call(document);
    return 'off';
  }
  const root = document.documentElement as Root;
  const request = root.requestFullscreen ?? root.webkitRequestFullscreen;
  if (!request) return 'unsupported';
  try {
    await request.call(root, { navigationUI: 'hide' });
  } catch {
    return 'unsupported';
  }
  // Only phones and tablets can turn the picture; elsewhere this is refused, which is fine.
  await (screen.orientation as Lockable | undefined)?.lock?.('landscape').catch(() => {});
  return 'on';
}

export function onFullscreenChange(run: () => void) {
  for (const type of ['fullscreenchange', 'webkitfullscreenchange']) document.addEventListener(type, run);
}
