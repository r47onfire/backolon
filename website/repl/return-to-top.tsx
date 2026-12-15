import { IconButton } from "./icons";

/**
 * Floating return-to-top button: hidden until the page is scrolled,
 * smooth-scrolls back up. The docs page carries the same button as static
 * markup (website/docs/index.html) with the .return-to-top class.
 */
export const makeReturnToTop = (): HTMLButtonElement => {
    const button = (
        <IconButton
            icon="toTop"
            title="Return to top"
            onClick={() => window.scrollTo({ top: 0, behavior: "auto" })}
        ></IconButton>
    ) as HTMLButtonElement;
    button.className = "icon-button return-to-top";
    const update = () =>
        button.classList.toggle("visible", window.scrollY > 400);
    window.addEventListener("scroll", update, { passive: true });
    update();
    return button;
};
