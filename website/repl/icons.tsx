// Inline SVG toolbar icons (stroke style, currentColor, no external
// assets). Each value is the inner markup of a 24x24 viewBox svg.

import { objectEntries } from "../../src";

export const icons = {
    save: '<path d="M5 3h11l3 3v15H5z"/><path d="M8 3v5h7V3"/><rect x="8" y="14" width="8" height="7"/>',
    add: '<path d="M12 5v14M5 12h14"/>',
    cut: '<circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M8.5 8.5 20 20M8.5 15.5 20 4"/>',
    copy: '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
    paste: '<rect x="5" y="4" width="14" height="18" rx="2"/><path d="M9 4a3 3 0 0 1 6 0"/><path d="M9 12h6M9 16h6"/>',
    run: '<path d="M7 4l13 8-13 8z"/>',
    stop: '<rect x="6" y="6" width="12" height="12"/>',
    reset: '<path d="M20 12a8 8 0 1 1-2.3-5.6"/><path d="M20 3v5h-5"/>',
    restartKernel: '<path d="M12 3v8"/><path d="M6.3 6.5a8 8 0 1 0 11.4 0"/>',
    runAll: '<path d="M4 4l9 8-9 8z"/><path d="M13 4l9 8-9 8z"/>',
    duplicate:
        '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/><path d="M15 12v6M12 15h6"/>',
    moveUp: '<path d="M12 19V5M5 12l7-7 7 7"/>',
    moveDown: '<path d="M12 5v14M19 12l-7 7-7-7"/>',
    addAbove: '<path d="M5 4h14"/><path d="M12 10v10M7 15h10"/>',
    addBelow: '<path d="M5 20h14"/><path d="M12 4v10M7 9h10"/>',
    trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14M10 11v6M14 11v6"/>',
    runBefore: '<path d="M5 4h14"/><path d="M9 10l8 5-8 5z"/>',
    runAfter: '<path d="M5 20h14"/><path d="M9 4l8 5-8 5z"/>',
    import: '<path d="M12 15V3m5 5-5-5-5 5"/><path d="M4 17v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3"/>',
    export: '<path d="M12 3v12m5-5-5 5-5-5"/><path d="M4 17v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3"/>',
    submit: '<path d="M20 5v7a4 4 0 0 1-4 4H5"/><path d="M9 12l-4 4 4 4"/>',
    toTop: '<path d="M12 19V5M5 12l7-7 7 7"/>',
    markdown:
        '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 15V9l3 3 3-3v6M17 9v6m0 0-2-2m2 2 2-2"/>',
    code: '<path d="m8 8-4 4 4 4M16 8l4 4-4 4"/>',
} as const;

export type IconName = keyof typeof icons;

/** An icon-only button with a tooltip and accessible label. */
export const IconButton = ({
    icon,
    title,
    onClick,
    className = "icon-button",
}: {
    icon: IconName;
    title: string;
    onClick?: () => void;
    className?: string;
}): HTMLButtonElement => {
    const button = (
        <button class={className} title={title} aria-label={title}></button>
    ) as HTMLButtonElement;
    // vanilla's make() uses document.createElement, which makes an
    // HTMLUnknownElement for "svg" that never renders; build the icon in
    // the SVG namespace instead. Setting innerHTML on a real SVG element
    // parses the paths as SVG elements.
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    for (const [attr, value] of objectEntries({
        viewBox: "0 0 24 24",
        width: "18",
        height: "18",
        fill: "none",
        stroke: "currentColor",
        "stroke-width": "2",
        "stroke-linejoin": "round",
        "stroke-linecap": "round",
        "aria-hidden": "true",
    }))
        svg.setAttribute(attr, value);
    svg.innerHTML = icons[icon];
    button.append(svg);
    if (onClick) button.addEventListener("click", onClick);
    return button;
};
