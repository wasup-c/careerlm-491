
import {
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from "vitest";

const mocks = vi.hoisted(() => ({
    updateMyMilestoneStatus: vi.fn(),
    revalidatePath: vi.fn(),
}));

vi.mock("@/lib/services", () => ({
    careerDataService: {
        updateMyMilestoneStatus:
            mocks.updateMyMilestoneStatus,
    },
}));

vi.mock("next/cache", () => ({
    revalidatePath: mocks.revalidatePath,
}));

import {
    updateMilestoneStatusAction,
} from "./actions";

function createFormData(
    milestoneId?: string,
    status?: string
): FormData {
    const formData = new FormData();

    if (milestoneId !== undefined) {
        formData.set("milestoneId", milestoneId);
    }

    if (status !== undefined) {
        formData.set("status", status);
    }

    return formData;
}

describe("Roadmap milestone server action", () => {
    beforeEach(() => {
        vi.resetAllMocks();

        mocks.updateMyMilestoneStatus
            .mockResolvedValue(undefined);
    });

    it.each([
        "not-started",
        "in-progress",
        "completed",
    ])(
        "accepts the valid status %s",
        async (status) => {
            await updateMilestoneStatusAction(
                createFormData("milestone-1", status)
            );

            expect(
                mocks.updateMyMilestoneStatus
            ).toHaveBeenCalledExactlyOnceWith(
                "milestone-1",
                status
            );
        }
    );

    it("trims whitespace from milestone IDs", async () => {
        await updateMilestoneStatusAction(
            createFormData("  milestone-1  ", "completed")
        );

        expect(
            mocks.updateMyMilestoneStatus
        ).toHaveBeenCalledExactlyOnceWith(
            "milestone-1",
            "completed"
        );
    });

    it.each([
        undefined,
        "",
        "   ",
    ])(
        "rejects missing or empty milestone IDs: %s",
        async (milestoneId) => {
            await expect(
                updateMilestoneStatusAction(
                    createFormData(milestoneId, "completed")
                )
            ).rejects.toThrow(
                "A milestone ID is required."
            );

            expect(
                mocks.updateMyMilestoneStatus
            ).not.toHaveBeenCalled();

            expect(
                mocks.revalidatePath
            ).not.toHaveBeenCalled();
        }
    );

    it.each([
        undefined,
        "",
        "invalid-status",
        "COMPLETED",
    ])(
        "rejects unsupported milestone statuses: %s",
        async (status) => {
            await expect(
                updateMilestoneStatusAction(
                    createFormData("milestone-1", status)
                )
            ).rejects.toThrow(
                "A valid milestone status is required."
            );

            expect(
                mocks.updateMyMilestoneStatus
            ).not.toHaveBeenCalled();

            expect(
                mocks.revalidatePath
            ).not.toHaveBeenCalled();
        }
    );

    it("rejects a file submitted as a milestone ID", async () => {
        const formData = createFormData(
            undefined,
            "completed"
        );

        formData.set(
            "milestoneId",
            new File(["invalid"], "invalid.txt")
        );

        await expect(
            updateMilestoneStatusAction(formData)
        ).rejects.toThrow(
            "A milestone ID is required."
        );

        expect(
            mocks.updateMyMilestoneStatus
        ).not.toHaveBeenCalled();

        expect(
            mocks.revalidatePath
        ).not.toHaveBeenCalled();
    });

    it("rejects a file submitted as a status", async () => {
        const formData = createFormData("milestone-1");

        formData.set(
            "status",
            new File(["invalid"], "invalid.txt")
        );

        await expect(
            updateMilestoneStatusAction(formData)
        ).rejects.toThrow(
            "A valid milestone status is required."
        );

        expect(
            mocks.updateMyMilestoneStatus
        ).not.toHaveBeenCalled();

        expect(
            mocks.revalidatePath
        ).not.toHaveBeenCalled();
    });

    it("revalidates all affected pages after saving progress", async () => {
        await updateMilestoneStatusAction(
            createFormData("milestone-1", "completed")
        );

        expect(
            mocks.revalidatePath
        ).toHaveBeenCalledTimes(3);

        expect(
            mocks.revalidatePath
        ).toHaveBeenCalledWith("/roadmap");

        expect(
            mocks.revalidatePath
        ).toHaveBeenCalledWith("/dashboard");

        expect(
            mocks.revalidatePath
        ).toHaveBeenCalledWith("/portfolio");
    });

    it("waits for persistence before revalidating pages", async () => {
        let finishUpdate!: () => void;

        mocks.updateMyMilestoneStatus
            .mockImplementationOnce(
                () =>
                    new Promise<void>((resolve) => {
                        finishUpdate = resolve;
                    })
            );

        const pendingUpdate =
            updateMilestoneStatusAction(
                createFormData("milestone-1", "completed")
            );

        expect(
            mocks.revalidatePath
        ).not.toHaveBeenCalled();

        finishUpdate();

        await pendingUpdate;

        expect(
            mocks.revalidatePath
        ).toHaveBeenCalledTimes(3);
    });

    it("does not revalidate pages when persistence fails", async () => {
        const error = new Error(
            "Database update failed"
        );

        mocks.updateMyMilestoneStatus
            .mockRejectedValueOnce(error);

        await expect(
            updateMilestoneStatusAction(
                createFormData("milestone-1", "completed")
            )
        ).rejects.toBe(error);

        expect(
            mocks.revalidatePath
        ).not.toHaveBeenCalled();
    });

    it("propagates authorization failures without revalidation", async () => {
        const error = new Error(
            "Unauthorized milestone update"
        );

        mocks.updateMyMilestoneStatus
            .mockRejectedValueOnce(error);

        await expect(
            updateMilestoneStatusAction(
                createFormData("milestone-1", "completed")
            )
        ).rejects.toBe(error);

        expect(
            mocks.revalidatePath
        ).not.toHaveBeenCalled();
    });
});
