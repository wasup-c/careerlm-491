
"use client";

import { useFormStatus } from "react-dom";

export default function SaveProgressButton() {
    const { pending } = useFormStatus();

    return (
        <button
            type="submit"
            disabled={pending}
            aria-busy={pending}
            className="rounded-md bg-teal-600 px-4 py-2 font-semibold text-white transition hover:bg-teal-700 disabled:cursor-not-allowed disabled:opacity-60"
        >
            {pending ? "Saving..." : "Save progress"}
        </button>
    );
}
