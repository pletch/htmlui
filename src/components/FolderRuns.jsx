import { faInfoCircle } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import axios from "axios";
import moment from "moment";
import React, { useCallback, useEffect, useState } from "react";
import Alert from "react-bootstrap/Alert";
import Button from "react-bootstrap/Button";
import Table from "react-bootstrap/Table";
import { baseName, sizeDisplayName } from "../utils/formatutils";
import { RunStateBadge, agoOnServer, imageRunState as runState, imageRunsRefreshMillis } from "./ImageRuns";

/**
 * Reads the folder snapshot run records of every computer the server's
 * connection may read, every imageRunsRefreshMillis. It returns null until
 * they are read, and while the server cannot list them.
 */
export function useFolderRuns() {
  const [runs, setRuns] = useState(null);

  const fetchRuns = useCallback(() => {
    axios
      .get("/api/v1/snapshots/runs")
      .then((result) => setRuns(result.data))
      .catch(() => setRuns(null));
  }, []);

  useEffect(() => {
    fetchRuns();
    const interval = window.setInterval(fetchRuns, imageRunsRefreshMillis);
    return () => window.clearInterval(interval);
  }, [fetchRuns]);

  return runs;
}

/**
 * Returns how far a running folder snapshot got, in percent of the size
 * estimated before it started, or null when it was not estimated.
 */
export function folderRunPercent(run) {
  const p = run.progress;
  if (!p || !(p.estimatedBytes > 0)) {
    return null;
  }

  return Math.min(Math.floor((((p.hashedBytes || 0) + (p.cachedBytes || 0)) / p.estimatedBytes) * 100), 100);
}

function plural(n, one, many) {
  return n.toLocaleString() + " " + (n === 1 ? one : many);
}

/** Returns what a folder snapshot is doing, or how it ended, in a sentence. */
export function folderRunDetails(run, bytesStringBase2) {
  const p = run.progress;
  const r = run.result;

  switch (runState(run)) {
    case "running":
    case "lost": {
      if (!p) {
        return "Snapshotting.";
      }

      const files = (p.hashedFiles || 0) + (p.cachedFiles || 0);
      let text =
        plural(files, "file", "files") +
        " (" +
        sizeDisplayName((p.hashedBytes || 0) + (p.cachedBytes || 0), bytesStringBase2) +
        ")";
      if (p.estimatedBytes > 0) {
        text += " of about " + sizeDisplayName(p.estimatedBytes, bytesStringBase2);
      }
      text += " done, " + sizeDisplayName(p.uploadedBytes || 0, bytesStringBase2) + " uploaded";
      if (p.errors > 0) {
        text += ", " + plural(p.errors, "error", "errors");
      }

      return text + ".";
    }

    case "succeeded": {
      let text =
        plural(r?.files || 0, "file", "files") +
        ", " +
        sizeDisplayName(r?.bytes || 0, bytesStringBase2) +
        (r?.newDataBytes !== undefined ? "; " + sizeDisplayName(r.newDataBytes, bytesStringBase2) + " new data" : "");
      if (r?.unchanged) {
        text += "; nothing changed, so no snapshot was saved";
      }
      if (r?.ignoredErrors > 0) {
        text += "; " + plural(r.ignoredErrors, "error was", "errors were") + " ignored";
      }

      return text + ".";
    }

    case "stopped":
      return r?.incomplete === "canceled"
        ? "Canceled; the next snapshot goes on from it."
        : "Stopped: " + r?.incomplete + ".";

    default:
      if (r?.errors > 0) {
        return plural(r.errors, "file or folder", "files or folders") + " could not be read.";
      }

      return r?.error || "The snapshot failed.";
  }
}

const runKey = (r) => r.host + "/" + r.user + "/" + r.path;

/**
 * Tells on the File Snapshots page which other computers' folder snapshots
 * failed or lost contact. Snapshots that go well are not mentioned: folders
 * are snapshotted often.
 */
export function FolderRunsBanner({ runs, onShowAll }) {
  if (!runs) {
    return null;
  }

  const trouble = runs.runs.filter((r) => r.host !== runs.localHost && ["failed", "lost"].includes(runState(r)));

  if (trouble.length === 0) {
    return null;
  }

  const shown = trouble.slice(0, 5);

  return (
    <Alert variant="warning" data-testid="folder-runs-banner">
      {shown.map((r) => (
        <div key={runKey(r)}>
          <strong>{r.host}</strong> {r.path}: <RunStateBadge run={r} />{" "}
          {runState(r) === "lost"
            ? "its snapshot stopped reporting " + agoOnServer(r.updatedAt, runs.serverTime) + "."
            : "its last snapshot failed " + agoOnServer(r.updatedAt, runs.serverTime) + "."}
        </div>
      ))}
      {trouble.length > shown.length && <div>... and {trouble.length - shown.length} more.</div>}
      <Button size="sm" variant="secondary" className="mt-2" onClick={onShowAll} data-testid="folder-runs-details">
        Details
      </Button>
    </Alert>
  );
}

function FolderRunRow({ run, runs, showUser, bytesStringBase2 }) {
  const [showErrors, setShowErrors] = useState(false);
  const state = runState(run);
  const key = runKey(run);
  const failed = run.result?.failedEntries || [];
  const testKey = run.host + "-" + baseName(run.path);

  return (
    <>
      <tr data-testid={"folder-run-" + testKey}>
        <td className="col-source">
          <span className="source-name">
            {run.host}
            {run.host === runs.localHost && <span className="text-muted"> (this computer)</span>}
          </span>
          {showUser && <span className="source-path">{run.user}</span>}
        </td>
        <td className="col-source">
          <span className="source-name">{baseName(run.path)}</span>
          <span className="source-path">{run.path}</span>
        </td>
        <td className="col-time">
          <RunStateBadge run={run} percent={folderRunPercent(run)} testId={"folder-run-state-" + testKey} />
        </td>
        <td className={state === "failed" ? "text-danger" : undefined} data-testid={"folder-run-details-" + testKey}>
          {folderRunDetails(run, bytesStringBase2)}
          {state === "failed" && run.result?.errors > 0 && run.result?.error && (
            <div className="small">{run.result.error}</div>
          )}
          {state === "lost" && (
            <div className="small text-muted">
              The computer may have lost power or its connection, or the snapshot ended without recording how.
            </div>
          )}
        </td>
        <td className="col-time" title={moment(run.updatedAt).toLocaleString()}>
          {agoOnServer(run.updatedAt, runs.serverTime)}
        </td>
        <td className="col-actions">
          {failed.length > 0 && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => setShowErrors(!showErrors)}
              aria-expanded={showErrors}
              aria-controls={"folder-run-errors-" + key}
              data-testid={"folder-run-errors-button-" + testKey}
            >
              {showErrors ? "Hide Errors" : "Errors"}
            </Button>
          )}
        </td>
      </tr>
      {showErrors && (
        <tr>
          <td colSpan={6}>
            <pre
              className="image-run-log small mb-0"
              id={"folder-run-errors-" + key}
              data-testid={"folder-run-errors-" + testKey}
            >
              {failed.map((e) => e.path + ": " + e.error).join("\n")}
              {run.result.errors > failed.length && "\n... and " + (run.result.errors - failed.length) + " more"}
            </pre>
          </td>
        </tr>
      )}
    </>
  );
}

/**
 * The Computers tab of File Snapshots: the snapshot going or the last
 * snapshot of each folder of each computer whose records the server's
 * connection may read.
 */
export function FolderRunsTab({ runs, bytesStringBase2 }) {
  if (!runs) {
    return (
      <Alert variant="info" data-testid="folder-runs-unavailable">
        <FontAwesomeIcon icon={faInfoCircle} /> The server does not report snapshot runs: it runs an older version of
        kopia.
      </Alert>
    );
  }

  if (runs.runs.length === 0) {
    return (
      <Alert variant="info" data-testid="folder-runs-empty">
        <FontAwesomeIcon icon={faInfoCircle} /> No snapshot runs are recorded yet. Computers record their snapshots from
        this version of kopia on. Through a repository server, you see the folders whose snapshots you may read.
      </Alert>
    );
  }

  const showUser = new Set(runs.runs.map((r) => r.user)).size > 1;

  return (
    <>
      <Table size="sm" hover className="image-runs" data-testid="folder-runs">
        <thead>
          <tr>
            <th>Computer</th>
            <th>Folder</th>
            <th>State</th>
            <th>Details</th>
            <th>Updated</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {runs.runs.map((r) => (
            <FolderRunRow key={runKey(r)} run={r} runs={runs} showUser={showUser} bytesStringBase2={bytesStringBase2} />
          ))}
        </tbody>
      </Table>
      <p className="small text-muted">
        A snapshot that takes more than 5 minutes shows its progress here, updated every 5 minutes. Through a repository
        server, you see the folders whose snapshots you may read.
      </p>
    </>
  );
}

/**
 * The banner and the tab together for a class component: they read the
 * runs once, through useFolderRuns.
 */
export function FolderRuns({ children }) {
  const runs = useFolderRuns();

  return children(runs);
}
