import React from "react";
import { describe, test, expect, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import "@testing-library/jest-dom";
import { DiskSettings, policyReadRule } from "../../src/components/DiskSettings";
import { setupAPIMock } from "../testutils/api-mocks";

const disk = (host) => ({ host, userName: "system", path: "image:disk:0f6ab3f2-1c3d-4e5f-8a9b-0c1d2e3f4a51" });

let axiosMock;

beforeEach(() => {
  axiosMock = setupAPIMock();
  // the disk has no policy of its own, or the server hides it
  axiosMock.onGet(/\/api\/v1\/policy\?/).reply(404, { code: "NOT_FOUND", error: "policy not found" });
  axiosMock.onPost(/\/api\/v1\/policy\/resolve/).reply(200, { effective: { retention: {} }, definition: {} });
});

afterEach(() => {
  axiosMock.reset();
});

function mockStatus(apiServerURL) {
  axiosMock.onGet("/api/v1/repo/status").reply(200, {
    connected: true,
    apiServerURL,
    username: "tim",
    hostname: "laptop",
  });
}

// waits until the status request is answered and its answer rendered
async function statusApplied() {
  await waitFor(() => expect(axiosMock.history.get.some((r) => r.url === "/api/v1/repo/status")).toBe(true));
  await new Promise((resolve) => setTimeout(resolve, 100));
}

const renderSettings = (source) =>
  render(
    <MemoryRouter>
      <DiskSettings source={source} title="Disk 1" onHide={() => {}} />
    </MemoryRouter>,
  );

describe("disk settings", () => {
  test("tell that a repository server may hide another computer's settings", async () => {
    mockStatus("https://mint-box:51516");
    renderSettings(disk("desktop"));

    const hint = await screen.findByTestId("disk-settings-acl-hint");
    expect(hint).toHaveTextContent("This disk belongs to desktop.");
    expect(hint).toHaveTextContent("lets tim@laptop read");
    expect(hint).toHaveTextContent("kopia server acl add --user tim@laptop --access READ --target type=policy");
  });

  test("say nothing of this computer's own disks", async () => {
    mockStatus("https://mint-box:51516");
    renderSettings(disk("laptop"));

    await statusApplied();
    await waitFor(() => expect(screen.queryByTestId("retention-error")).not.toBeInTheDocument());
    expect(screen.queryByTestId("disk-settings-acl-hint")).not.toBeInTheDocument();
  });

  test("say nothing when the repository is not behind a server", async () => {
    mockStatus("");
    renderSettings(disk("desktop"));

    await statusApplied();
    expect(screen.queryByTestId("disk-settings-acl-hint")).not.toBeInTheDocument();
  });

  test("the rule", () => {
    expect(policyReadRule("tim@laptop")).toBe(
      "kopia server acl add --user tim@laptop --access READ --target type=policy",
    );
  });
});
