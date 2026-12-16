import { IconButton } from "./icons";

/**
 * Bun's CSS bundler cannot parse scroll-state() yet; unsupported browsers
 * ignore both rules and the JS toggle below covers them.
 */
document.head.append(
    <style>
        {
            "html{container-type:scroll-state;container-name:page-scroller}@container page-scroller scroll-state(scrollable:top){.return-to-top{opacity:1;visibility:visible;pointer-events:auto}}"
        }
    </style>,
);

/**
 * Floating return-to-top button: hidden until the page is scrolled.
 *
 * Which element scrolls depends on the page: the window on both the REPL and
 * docs pages, plus the docs sidebar, which is its own sticky overflow container
 * (max-height: 100vh in main.css). A window scroll listener never fires for the
 * sidebar, so listen for scroll in the capture phase on the document -- scroll
 * events do not bubble, but they do capture -- and look at the event target's
 * scrollTop.
 *
 * Only page-level scrollers count: the document itself, or an element at least
 * (nearly) a viewport tall like the sidebar. That keeps nested scrollers (a
 * long code cell's textarea, an output pane) from summoning the button.
 *
 * Clicking scrolls every page-level scroller seen so far back to the top.
 * behavior: "auto" defers to the CSS scroll-behavior, which is smooth unless
 * the user prefers reduced motion (see main.css).
 */
export const ReturnToTop = (): HTMLButtonElement => {
    // Last known scrollTop of each page-level scroller, keyed by the
    // element (the document's scrolling element stands in for window).
    const positions = new Map<Element, number>();

    const findWholePageScroller = (
        target: EventTarget | null,
    ): Element | null => {
        if (target === document) return document.scrollingElement;
        if (!(target instanceof Element)) return null;
        if (
            target === document.scrollingElement ||
            target === document.body ||
            target.clientHeight >= window.innerHeight * 0.9
        )
            return target;
        return null;
    };

    const cssShowsForPageScroll =
        typeof CSS !== "undefined" &&
        CSS.supports("container-type: scroll-state");

    const update = () => {
        const pageScrolled = Math.max(
            window.scrollY,
            document.scrollingElement?.scrollTop ?? 0,
        );
        const innerScrolled = Math.max(0, ...positions.values());
        button.classList.toggle(
            "visible",
            innerScrolled > 400 ||
                (!cssShowsForPageScroll && pageScrolled > 400),
        );
    };

    const button = (
        <IconButton
            icon="toTop"
            title="Return to top"
            onClick={() => {
                window.scrollTo({ top: 0, behavior: "auto" });
                for (const scroller of positions.keys())
                    scroller.scrollTo({ top: 0, behavior: "auto" });
            }}
        ></IconButton>
    ) as HTMLButtonElement;
    button.classList.add("return-to-top");

    const onScroll = (event: Event) => {
        const scroller = findWholePageScroller(event.target);
        // positions tracks inner scrollers only; page scroll is read
        // directly in update() (and shown by CSS where supported).
        if (
            scroller &&
            scroller !== document.scrollingElement &&
            scroller !== document.body
        )
            positions.set(scroller, scroller.scrollTop);
        update();
    };
    document.addEventListener("scroll", onScroll, {
        capture: true,
        passive: true,
    });
    // Belt and braces for the one known inner scroller, in case a
    // browser's capture phase skips non-bubbling scroll events.
    document
        .querySelector(".sidebar")
        ?.addEventListener("scroll", onScroll, { passive: true });
    update();
    return button;
};
