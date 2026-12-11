import React from "react";
import { describe, test, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import "@testing-library/jest-dom";
import {
  ImageRunsBanner,
  ImageRunsTab,
  agoOnServer,
  imageRunAlertKey,
  imageRunDetails,
  imageRunState,
} from "../../src/components/ImageRuns";

const serverTime = "2026-11-28T12:00:00Z";

const running = {
  host: "pc-b",
  user: "system",
  state: "running",
  updatedAt: "2026-11-28T11:57:00Z",
  lostAfter: "2026-11-28T12:12:00Z",
  progress: {
    volumes: ["C:"],
    disk: 1,
    disks: 2,
    partition: 3,
    partitions: 4,
    partitionName: "C",
    bytesDone: 50000000000,
    bytesTotal: 100000000000,
    uploadedBytes: 2000000000,
  },
  log: ["2026-11-28T11:00:00Z INFO imaging"],
};

const lost = {
  host: "pc-c",
  user: "system",
  state: "running",
  lost: true,
  updatedAt: "2026-11-28T10:00:00Z",
  progress: { volumes: ["C:"], disk: 1, disks: 1 },
};

const failed = {
  host: "pc-d",
  user: "system",
  state: "failed",
  updatedAt: "2026-11-28T09:00:00Z",
  result: { volumes: ["C:"], error: "unable to image disk 0: access denied" },
  log: ["2026-11-28T08:59:00Z ERROR access denied", "2026-11-28T09:00:00Z INFO done"],
};

const succeeded = {
  host: "pc",
  user: "system",
  state: "succeeded",
  updatedAt: "2026-11-28T03:00:00Z",
  result: {
    volumes: ["C:"],
    success: true,
    images: [{ snapshotId: "m1", bytesRead: 200000000000 }],
  },
};

const runsOf = (...runs) => ({ runs, localHost: "pc", localUsername: "system", serverTime });

describe("image runs", () => {
  test("states", () => {
    expect(imageRunState(running)).toBe("running");
    expect(imageRunState(lost)).toBe("lost");
    expect(imageRunState(failed)).toBe("failed");
    expect(imageRunState(succeeded)).toBe("succeeded");
  });

  test("details", () => {
    expect(imageRunDetails(running, false)).toBe(
      "Imaging the disks holding C:, disk 1 of 2, partition 3 of 4 (C): 50 GB of 100 GB of this disk done, 2 GB uploaded.",
    );
    expect(imageRunDetails(failed, false)).toBe("unable to image disk 0: access denied");
    expect(imageRunDetails(succeeded, false)).toBe("Imaged C: (1 image, 200 GB read).");
    expect(imageRunDetails({ ...succeeded, state: "stopped" }, false)).toMatch(/^Stopped while imaging C:/);
  });

  test("times are measured with the server's clock", () => {
    expect(agoOnServer("2026-11-28T11:57:00Z", serverTime)).toBe("3 minutes ago");
    // a record newer than the listing, from a clock ahead of the server's
    expect(agoOnServer("2026-11-28T12:01:00Z", serverTime)).toBe("a few seconds ago");
  });

  test("the banner tells of other computers' runs going, failed or lost", async () => {
    const onShowAll = vi.fn();
    render(<ImageRunsBanner runs={runsOf(running, lost, failed, succeeded)} onShowAll={onShowAll} />);

    const banner = screen.getByTestId("image-runs-banner");
    expect(banner).toHaveTextContent("pc-b is creating an image: Running 25%");
    expect(banner).toHaveTextContent("pc-c: Lost contact its image run stopped reporting 2 hours ago.");
    expect(banner).toHaveTextContent("pc-d: Failed its last image run failed 3 hours ago.");
    expect(banner).toHaveClass("alert-warning");

    await userEvent.setup().click(screen.getByTestId("image-runs-details"));
    expect(onShowAll).toHaveBeenCalled();
  });

  test("a failed or lost run can be dismissed until the next one", async () => {
    const onDismiss = vi.fn();
    const runs = runsOf(running, lost, failed);

    const { rerender } = render(
      <ImageRunsBanner runs={runs} onShowAll={() => {}} dismissed={[]} onDismiss={onDismiss} />,
    );
    expect(screen.queryByTestId("dismiss-run-pc-b")).not.toBeInTheDocument();

    await userEvent.setup().click(screen.getByTestId("dismiss-run-pc-d"));
    expect(onDismiss).toHaveBeenCalledWith("run:pc-d/system:failed:2026-11-28T09:00:00Z");
    expect(imageRunAlertKey(lost)).toBe("run:pc-c/system:lost:2026-11-28T10:00:00Z");

    const dismissed = [imageRunAlertKey(failed), imageRunAlertKey(lost)];
    rerender(<ImageRunsBanner runs={runs} onShowAll={() => {}} dismissed={dismissed} onDismiss={onDismiss} />);

    const banner = screen.getByTestId("image-runs-banner");
    expect(banner).not.toHaveTextContent("pc-d");
    expect(banner).not.toHaveTextContent("pc-c");
    expect(banner).toHaveTextContent("pc-b is creating an image");
    expect(banner).toHaveClass("alert-info");

    // the next run that fails shows again
    rerender(
      <ImageRunsBanner
        runs={runsOf({ ...failed, updatedAt: "2026-11-28T11:00:00Z" })}
        onShowAll={() => {}}
        dismissed={dismissed}
        onDismiss={onDismiss}
      />,
    );
    expect(screen.getByTestId("image-runs-banner")).toHaveTextContent("pc-d: Failed");
  });

  test("the banner leaves out this computer and runs that went well", () => {
    const { container } = render(
      <ImageRunsBanner
        runs={runsOf({ ...running, host: "pc" }, { ...succeeded, host: "pc-e" })}
        onShowAll={() => {}}
      />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  test("the tab lists every computer, with its log on demand", async () => {
    render(<ImageRunsTab runs={runsOf(running, lost, failed, succeeded)} bytesStringBase2={false} />);

    expect(screen.getByTestId("image-run-state-pc-b")).toHaveTextContent("Running 25%");
    expect(screen.getByTestId("image-run-state-pc-b")).toHaveClass("bg-primary");
    expect(screen.getByTestId("image-run-state-pc-c")).toHaveTextContent("Lost contact");
    expect(screen.getByTestId("image-run-state-pc-c")).toHaveClass("text-dark");
    expect(screen.getByTestId("image-run-state-pc-d")).toHaveClass("bg-danger");
    expect(screen.getByTestId("image-run-state-pc")).toHaveClass("bg-success");
    expect(screen.getByTestId("image-run-pc")).toHaveTextContent("(this computer)");
    expect(screen.getByTestId("image-run-details-pc-d")).toHaveClass("text-danger");
    expect(screen.getByTestId("image-run-pc-b")).toHaveTextContent("3 minutes ago");

    // a computer without log lines has no Log button
    expect(screen.queryByTestId("image-run-log-button-pc")).not.toBeInTheDocument();

    const user = userEvent.setup();
    expect(screen.queryByTestId("image-run-log-pc-d")).not.toBeInTheDocument();
    await user.click(screen.getByTestId("image-run-log-button-pc-d"));
    expect(screen.getByTestId("image-run-log-pc-d")).toHaveTextContent("ERROR access denied");
    await user.click(screen.getByTestId("image-run-log-button-pc-d"));
    expect(screen.queryByTestId("image-run-log-pc-d")).not.toBeInTheDocument();
  });

  test("the tab tells when the server cannot list runs, or none are recorded", () => {
    const { rerender } = render(<ImageRunsTab runs={null} />);
    expect(screen.getByTestId("image-runs-unavailable")).toBeInTheDocument();

    rerender(<ImageRunsTab runs={runsOf()} />);
    expect(screen.getByTestId("image-runs-empty")).toBeInTheDocument();
  });
});
