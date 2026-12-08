
import {
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from "vitest";

import {
    render,
    screen,
} from "@testing-library/react";

const mocks = vi.hoisted(() => ({
    useFormStatus: vi.fn(),
}));

vi.mock("react-dom", async (importOriginal) => {
    const actual =
        await importOriginal<typeof import("react-dom")>();

    return {
        ...actual,
        useFormStatus: mocks.useFormStatus,
    };
});

import SaveProgressButton from "./SaveProgressButton";

describe("SaveProgressButton", () => {
    beforeEach(() => {
        vi.resetAllMocks();

        mocks.useFormStatus.mockReturnValue({
            pending: false,
            data: null,
            method: null,
            action: null,
        });
    });

    it("displays an enabled save button when idle", () => {
        render(<SaveProgressButton />);

        const button = screen.getByRole("button", {
            name: "Save progress",
        });

        expect(button).toBeEnabled();
        expect(button).toHaveAttribute("type", "submit");
        expect(button).toHaveAttribute("aria-busy", "false");
    });

    it("displays saving feedback during submission", () => {
        mocks.useFormStatus.mockReturnValue({
            pending: true,
        });

        render(<SaveProgressButton />);

        expect(
            screen.getByRole("button", {
                name: "Saving...",
            })
        ).toBeInTheDocument();
    });

    it("disables the button while saving", () => {
        mocks.useFormStatus.mockReturnValue({
            pending: true,
        });

        render(<SaveProgressButton />);

        const button = screen.getByRole("button", {
            name: "Saving...",
        });

        expect(button).toBeDisabled();
        expect(button).toHaveAttribute("aria-busy", "true");
    });

    it("restores the enabled button after saving finishes", () => {
        mocks.useFormStatus.mockReturnValue({
            pending: true,
        });

        const { rerender } = render(
            <SaveProgressButton />
        );

        expect(
            screen.getByRole("button", {
                name: "Saving...",
            })
        ).toBeDisabled();

        mocks.useFormStatus.mockReturnValue({
            pending: false,
        });

        rerender(<SaveProgressButton />);

        expect(
            screen.getByRole("button", {
                name: "Save progress",
            })
        ).toBeEnabled();
    });
});
