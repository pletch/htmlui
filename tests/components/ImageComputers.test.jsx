import React from "react";
import { describe, test, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import "@testing-library/jest-dom";
import { ImageComputersTab, inOnServer, overdueComputers, scheduledText } from "../../src/components/ImageComputers";
import { ImageRunsBanner, overdueAlertKey, overdueText } from "../../src/components/ImageRuns";
import moment from "moment";

const serverTime = "2026-12-05T12:00:00Z";

const laptop = {
  host: "laptop",
  user: "system",
  overdue: true,
  schedule: { host: "laptop", user: "system", disks: [{ volumes: ["C:"], at: "02:00", task: "Image create" }] },
  run: {
    host: "laptop",
    user: "system",
    state: "failed",
    updatedAt: "2026-12-04T02:30:00Z",
    result: { volumes: ["C:"], error: "unable to image disk 0: access denied" },
    log: ["2026-12-04T02:30:00Z ERROR access denied"],
  },
  disks: [
    {
      source: { host: "laptop", userName: "system", path: "image:disk:1" },
      volumes: ["C:"],
      images: 4,
      latestImageId: "m1",
      latestImageTime: "2026-12-03T02:00:00Z",
      latestBytesRead: 100000000000,
      scheduled: { volumes: ["C:"], at: "02:00", task: "Image create" },
      lastDue: "2026-12-05T02:00:00Z",
      nextDue: "2026-12-06T02:00:00Z",
      overdue: true,
    },
    {
      volumes: ["E:"],
      images: 0,
      scheduled: { volumes: ["E:"], at: "03:00", days: ["Saturday"], task: "Image create 2" },
      nextDue: "2026-12-05T15:00:00Z",
    },
  ],
};

const desktop = {
  host: "desktop",
  user: "system",
  disks: [
    {
      source: { host: "desktop", userName: "system", path: "image:disk:2" },
      volumes: ["C:", "D:"],
      images: 1,
      latestImageId: "m2",
      latestImageTime: "2026-12-05T11:00:00Z",
    },
  ],
};

const computersOf = (...computers) => ({ computers, localHost: "desktop", localUsername: "system", serverTime });

describe("image computers", () => {
  test("schedules and times", () => {
    expect(scheduledText({ at: "02:00" })).toBe("every day at 02:00");
    expect(scheduledText({ at: "21:30", days: ["Monday", "Friday"] })).toBe("on Monday, Friday at 21:30");
    expect(inOnServer("2026-12-05T15:00:00Z", serverTime)).toBe("in 3 hours");
  });

  test("the tab shows each computer's disks, schedules and run", async () => {
    render(<ImageComputersTab computers={computersOf(desktop, laptop)} bytesStringBase2={false} />);

    const row = screen.getByTestId("computer-laptop");
    expect(row).toHaveTextContent("Image overdue");
    expect(row).toHaveTextContent("C: last image 2 days ago (100 GB read), 4 images");
    expect(row).toHaveTextContent("imaged every day at 02:00, next in 14 hours");
    expect(row).toHaveTextContent("Overdue: due 10 hours ago");
    expect(row).toHaveTextContent("E: no image yet · imaged on Saturday at 03:00, next in 3 hours");
    expect(screen.getByTestId("computer-run-laptop")).toHaveTextContent("unable to image disk 0: access denied");

    const mine = screen.getByTestId("computer-desktop");
    expect(mine).toHaveTextContent("desktop (this computer)");
    expect(mine).toHaveTextContent("C: D: last image an hour ago, 1 image · not scheduled");
    expect(mine).toHaveTextContent("No schedule recorded");
    expect(mine).toHaveTextContent("No run recorded.");
    expect(mine).not.toHaveTextContent("overdue");

    const user = userEvent.setup();
    await user.click(screen.getByTestId("computer-log-button-laptop"));
    expect(screen.getByTestId("computer-log-laptop")).toHaveTextContent("ERROR access denied");
  });

  test("a paused schedule shows no next time", () => {
    const paused = { ...laptop, overdue: false, schedule: { ...laptop.schedule, paused: true } };
    paused.disks = [{ ...laptop.disks[0], overdue: false }];

    render(<ImageComputersTab computers={computersOf(paused)} bytesStringBase2={false} />);
    expect(screen.getByTestId("computer-laptop")).toHaveTextContent("imaged every day at 02:00 (paused)");
  });

  test("with a server that cannot summarize computers, the tab lists runs", () => {
    const runs = { runs: [laptop.run], localHost: "desktop", localUsername: "system", serverTime };
    const { rerender } = render(<ImageComputersTab computers={null} runs={runs} />);
    expect(screen.getByTestId("image-runs")).toBeInTheDocument();

    rerender(<ImageComputersTab computers={computersOf()} runs={runs} />);
    expect(screen.getByTestId("computers-empty")).toBeInTheDocument();
  });

  test("the banner tells of other computers' overdue images", () => {
    const overdue = overdueComputers(computersOf(desktop, laptop, { ...laptop, host: "desktop" }));
    expect(overdue.map((c) => c.host)).toEqual(["laptop"]);

    render(<ImageRunsBanner runs={null} overdue={overdue} onShowAll={() => {}} />);
    // the time it was due and the last image, in the browser's time zone
    expect(screen.getByTestId("image-overdue-laptop")).toHaveTextContent(
      "laptop: missed its image of C: due " +
        moment("2026-12-05T02:00:00Z").format("ddd LT") +
        " (last image " +
        moment("2026-12-03T02:00:00Z").format("ddd, MMM D") +
        ").",
    );
    expect(screen.getByTestId("image-runs-banner")).toHaveClass("alert-warning");
    expect(screen.queryByTestId("dismiss-overdue-laptop")).not.toBeInTheDocument();
  });

  test("the banner tells of the disk due last, and of a disk without images", () => {
    const later = { ...laptop.disks[1], overdue: true, lastDue: "2026-12-05T08:00:00Z" };
    const computer = { ...laptop, disks: [laptop.disks[0], later] };

    expect(overdueText(computer)).toBe(
      "missed its image of E: due " + moment(later.lastDue).format("ddd LT") + " (no image yet).",
    );
    expect(overdueAlertKey(computer)).toBe("overdue:laptop/system:2026-12-05T08:00:00Z");
  });

  test("a missed image can be dismissed until the next one is missed", async () => {
    const onDismiss = vi.fn();
    const overdue = overdueComputers(computersOf(laptop));

    const { rerender, container } = render(
      <ImageRunsBanner runs={null} overdue={overdue} onShowAll={() => {}} dismissed={[]} onDismiss={onDismiss} />,
    );

    await userEvent.setup().click(screen.getByTestId("dismiss-overdue-laptop"));
    expect(onDismiss).toHaveBeenCalledWith("overdue:laptop/system:2026-12-05T02:00:00Z");

    rerender(
      <ImageRunsBanner
        runs={null}
        overdue={overdue}
        onShowAll={() => {}}
        dismissed={["overdue:laptop/system:2026-12-05T02:00:00Z"]}
        onDismiss={onDismiss}
      />,
    );
    expect(container).toBeEmptyDOMElement();

    // the next image missed shows again
    const next = { ...laptop, disks: [{ ...laptop.disks[0], lastDue: "2026-12-06T02:00:00Z" }] };
    rerender(
      <ImageRunsBanner
        runs={null}
        overdue={[next]}
        onShowAll={() => {}}
        dismissed={["overdue:laptop/system:2026-12-05T02:00:00Z"]}
        onDismiss={onDismiss}
      />,
    );
    expect(screen.getByTestId("image-overdue-laptop")).toBeInTheDocument();
  });
});
