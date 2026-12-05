import React from "react";
import { describe, test, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, waitFor, act } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import "@testing-library/jest-dom";
import { setupAPIMock } from "../testutils/api-mocks";
import { ImageCompareDialog, compareProgressText, imageCompareRefreshMillis } from "../../src/components/ImageCompare";

const newer = { id: "m3", startTime: "2026-12-05T02:00:00Z" };
const older = [
  { id: "m2", startTime: "2026-12-04T02:00:00Z" },
  { id: "m1", startTime: "2026-12-03T02:00:00Z" },
];

const result = {
  seed: 5,
  volumes: [
    {
      entryName: "p3-C.img",
      kind: "ntfs",
      chunkSize: 4194304,
      size: 100000000000,
      chunks: 1000,
      unchangedChunks: 900,
      movedChunks: 10,
      newChunks: 90,
      newChunkBytes: 377487360,
      sampledChunks: 90,
      sampledBytes: 377487360,
      changedBytes: 50000000,
      blocks: [
        { size: 4194304, sampleNewBytes: 377487360, newBytes: 377487360, listEntries: 1000 },
        { size: 1048576, sampleNewBytes: 100000000, newBytes: 100000000, listEntries: 4000 },
      ],
      groups: [{ path: "\\Users\\tim\\AppData", changedBytes: 30000000, chunkCost: 200000000 }],
    },
  ],
};

let axiosMock;

beforeEach(() => {
  axiosMock = setupAPIMock();
});

afterEach(() => {
  axiosMock.reset();
  vi.useRealTimers();
});

describe("image compare", () => {
  test("progress text", () => {
    expect(compareProgressText({ state: "queued" })).toBe("Waiting for another comparison to end.");
    expect(compareProgressText({ state: "running" })).toBe("Starting.");
    expect(
      compareProgressText({ state: "running", volume: "p3-C.img", stage: "fetching chunks", done: 5, total: 90 }),
    ).toBe("p3-C.img: fetching chunks (5 of 90).");
  });

  test("a comparison worked out before shows at once", async () => {
    axiosMock.onPost("/api/v1/images/compare").reply((config) => {
      const req = JSON.parse(config.data);
      expect(req).toEqual({ older: "m2", newer: "m3", sample: 1000, files: true, start: false });

      return [
        200,
        { ...req, state: "done", result, startedAt: "2026-12-05T10:00:00Z", finishedAt: "2026-12-05T10:05:00Z" },
      ];
    });

    render(<ImageCompareDialog show onHide={() => {}} image={newer} older={older} bytesStringBase2={false} />);

    await waitFor(() => expect(screen.getByTestId("compare-result")).toBeInTheDocument());
    expect(screen.getByTestId("compare-volume-p3-C.img")).toHaveTextContent("Unchanged 900, moved 10, new 90 chunks");
    expect(screen.getByTestId("compare-blocks-p3-C.img")).toHaveTextContent("26%");
    expect(screen.getByTestId("compare-groups-p3-C.img")).toHaveTextContent("\\Users\\tim\\AppData");
    expect(screen.getByTestId("compare-start")).toBeDisabled();
  });

  test("starts a comparison and follows it until done", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });

    const asked = [];
    let polls = 0;

    axiosMock.onPost("/api/v1/images/compare").reply((config) => {
      const req = JSON.parse(config.data);
      asked.push(req);

      if (!req.start && asked.filter((r) => r.start).length === 0) {
        return [200, { ...req, state: "none" }];
      }

      polls++;
      if (polls < 3) {
        return [200, { ...req, state: "running", volume: "p3-C.img", stage: "fetching chunks", done: polls, total: 3 }];
      }

      return [200, { ...req, state: "done", result, finishedAt: "2026-12-05T10:05:00Z" }];
    });

    render(<ImageCompareDialog show onHide={() => {}} image={newer} older={older} bytesStringBase2={false} />);

    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });

    // the older image and the options make the request
    await waitFor(() => expect(asked).toHaveLength(1));
    await user.selectOptions(screen.getByTestId("compare-older"), "m1");
    await user.selectOptions(screen.getByTestId("compare-sample"), "200");
    await user.click(screen.getByTestId("compare-files"));
    await waitFor(() =>
      expect(asked.at(-1)).toEqual({ older: "m1", newer: "m3", sample: 200, files: false, start: false }),
    );

    await user.click(screen.getByTestId("compare-start"));
    await waitFor(() =>
      expect(screen.getByTestId("compare-progress")).toHaveTextContent("p3-C.img: fetching chunks (1 of 3)."),
    );
    expect(asked.at(-1).start).toBe(true);

    await act(() => vi.advanceTimersByTimeAsync(imageCompareRefreshMillis * 3));
    await waitFor(() => expect(screen.getByTestId("compare-result")).toBeInTheDocument());
    expect(screen.queryByTestId("compare-progress")).not.toBeInTheDocument();
  });

  test("tells why a comparison failed and lets it start again", async () => {
    axiosMock.onPost("/api/v1/images/compare").reply((config) => {
      const req = JSON.parse(config.data);
      return [200, { ...req, state: "failed", error: "unable to read the MFT" }];
    });

    render(<ImageCompareDialog show onHide={() => {}} image={newer} older={older} bytesStringBase2={false} />);

    await waitFor(() => expect(screen.getByTestId("compare-failed")).toHaveTextContent("unable to read the MFT"));
    expect(screen.getByTestId("compare-start")).toHaveTextContent("Compare Again");
    expect(screen.getByTestId("compare-start")).toBeEnabled();
  });

  test("tells when the server refuses", async () => {
    axiosMock.onPost("/api/v1/images/compare").reply(500, { error: "access denied" });

    render(<ImageCompareDialog show onHide={() => {}} image={newer} older={older} bytesStringBase2={false} />);

    await waitFor(() => expect(screen.getByTestId("compare-error")).toHaveTextContent("access denied"));
  });
});
