import React from "react";
import { describe, test, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import "@testing-library/jest-dom";
import { FolderRunsBanner, FolderRunsTab, folderRunDetails, folderRunPercent } from "../../src/components/FolderRuns";

const serverTime = "2026-11-28T12:00:00Z";

const running = {
  host: "laptop",
  user: "tim",
  path: "C:\\Users\\tim\\Videos",
  state: "running",
  updatedAt: "2026-11-28T11:58:00Z",
  progress: {
    startTime: "2026-11-28T11:00:00Z",
    hashedFiles: 10,
    cachedFiles: 90,
    hashedBytes: 20000000000,
    cachedBytes: 5000000000,
    uploadedBytes: 3000000000,
    estimatedBytes: 100000000000,
    errors: 0,
  },
};

const failed = {
  host: "desktop",
  user: "tim",
  path: "C:\\Users\\tim\\Documents",
  state: "failed",
  updatedAt: "2026-11-28T09:00:00Z",
  result: {
    error: "Found 2 fatal error(s) while snapshotting tim@desktop:C:\\Users\\tim\\Documents.",
    errors: 2,
    files: 1000,
    failedEntries: [{ path: "taxes.xlsx", error: "The process cannot access the file" }],
  },
};

const gone = {
  host: "desktop",
  user: "tim",
  path: "D:\\Projects",
  state: "failed",
  updatedAt: "2026-11-28T08:00:00Z",
  result: { error: "unable to create local filesystem: The system cannot find the path specified." },
};

const lost = {
  host: "nas-box",
  user: "root",
  path: "/srv/share",
  state: "running",
  lost: true,
  updatedAt: "2026-11-28T06:00:00Z",
  progress: { hashedFiles: 1 },
};

const succeeded = {
  host: "pc",
  user: "tim",
  path: "C:\\Users\\tim\\Pictures",
  state: "succeeded",
  updatedAt: "2026-11-28T11:00:00Z",
  result: { snapshotId: "m1", files: 1234, bytes: 5000000000, newDataBytes: 1000000, ignoredErrors: 1 },
};

const runsOf = (...runs) => ({ runs, localHost: "pc", localUsername: "tim", serverTime });

describe("folder runs", () => {
  test("percent of the estimate", () => {
    expect(folderRunPercent(running)).toBe(25);
    expect(folderRunPercent(lost)).toBeNull();
    expect(folderRunPercent(succeeded)).toBeNull();
  });

  test("details", () => {
    expect(folderRunDetails(running, false)).toBe("100 files (25 GB) of about 100 GB done, 3 GB uploaded.");
    expect(folderRunDetails(failed, false)).toBe("2 files or folders could not be read.");
    expect(folderRunDetails(gone, false)).toBe(
      "unable to create local filesystem: The system cannot find the path specified.",
    );
    expect(folderRunDetails(succeeded, false)).toBe("1,234 files, 5 GB; 1 MB new data; 1 error was ignored.");
    expect(folderRunDetails({ ...succeeded, result: { files: 1, bytes: 10, unchanged: true } }, false)).toBe(
      "1 file, 10 B; nothing changed, so no snapshot was saved.",
    );
    expect(folderRunDetails({ ...succeeded, state: "stopped", result: { incomplete: "canceled" } }, false)).toMatch(
      /^Canceled/,
    );
  });

  test("the banner tells of other computers' failed or lost snapshots only", async () => {
    const onShowAll = vi.fn();
    render(
      <FolderRunsBanner
        runs={runsOf(running, failed, lost, succeeded, { ...failed, host: "pc" })}
        onShowAll={onShowAll}
      />,
    );

    const banner = screen.getByTestId("folder-runs-banner");
    expect(banner).toHaveTextContent("desktop C:\\Users\\tim\\Documents: Failed its last snapshot failed 3 hours ago.");
    expect(banner).toHaveTextContent("nas-box /srv/share: Lost contact its snapshot stopped reporting 6 hours ago.");
    expect(banner).not.toHaveTextContent("laptop");
    expect(banner).not.toHaveTextContent("pc ");

    await userEvent.setup().click(screen.getByTestId("folder-runs-details"));
    expect(onShowAll).toHaveBeenCalled();
  });

  test("the banner stays away when all is well", () => {
    const { container } = render(<FolderRunsBanner runs={runsOf(running, succeeded)} onShowAll={() => {}} />);
    expect(container).toBeEmptyDOMElement();

    const { container: none } = render(<FolderRunsBanner runs={null} onShowAll={() => {}} />);
    expect(none).toBeEmptyDOMElement();
  });

  test("the tab lists every folder, with its unreadable files on demand", async () => {
    render(<FolderRunsTab runs={runsOf(running, failed, gone, lost, succeeded)} bytesStringBase2={false} />);

    expect(screen.getByTestId("folder-run-state-laptop-Videos")).toHaveTextContent("Running 25%");
    expect(screen.getByTestId("folder-run-state-desktop-Documents")).toHaveClass("bg-danger");
    expect(screen.getByTestId("folder-run-details-desktop-Documents")).toHaveTextContent(
      "2 files or folders could not be read.Found 2 fatal error(s)",
    );
    expect(screen.getByTestId("folder-run-state-nas-box-share")).toHaveTextContent("Lost contact");
    expect(screen.getByTestId("folder-run-pc-Pictures")).toHaveTextContent("(this computer)");
    expect(screen.getByTestId("folder-run-laptop-Videos")).toHaveTextContent("2 minutes ago");
    // several users: each row names its user
    expect(screen.getByTestId("folder-run-nas-box-share")).toHaveTextContent("root");

    expect(screen.queryByTestId("folder-run-errors-button-desktop-Projects")).not.toBeInTheDocument();

    const user = userEvent.setup();
    await user.click(screen.getByTestId("folder-run-errors-button-desktop-Documents"));
    const errors = screen.getByTestId("folder-run-errors-desktop-Documents");
    expect(errors).toHaveTextContent("taxes.xlsx: The process cannot access the file");
    expect(errors).toHaveTextContent("... and 1 more");
  });

  test("the tab tells when the server cannot list runs, or none are recorded", () => {
    const { rerender } = render(<FolderRunsTab runs={null} />);
    expect(screen.getByTestId("folder-runs-unavailable")).toBeInTheDocument();

    rerender(<FolderRunsTab runs={runsOf()} />);
    expect(screen.getByTestId("folder-runs-empty")).toBeInTheDocument();
  });
});
