import { faInfoCircle, faXmark } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import axios from "axios";
import moment from "moment";
import React, { useCallback, useEffect, useState } from "react";
import Alert from "react-bootstrap/Alert";
import Badge from "react-bootstrap/Badge";
import Button from "react-bootstrap/Button";
import Table from "react-bootstrap/Table";
import { sizeDisplayName } from "../utils/formatutils";
import { progressFraction } from "../utils/imageutil";

// Image runs save their record every 5 minutes, so polling more often
// mostly reads the same records.
export const imageRunsRefreshMillis = 30000;

/**
 * Reads the image run records of every computer the server's connection may
 * read, every imageRunsRefreshMillis. It returns null until they are read,
 * and while the server cannot list them, as servers older than the records
 * cannot.
 */
export function useImageRuns() {
  const [runs, setRuns] = useState(null);

  const fetchRuns = useCallback(() => {
    axios
      .get("/api/v1/images/runs")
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
 * Returns the state of a run as the page shows it: "running", "lost" for a
 * run that stopped saving its record while going, or the state it ended in.
 */
export function imageRunState(run) {
  if (run.state === "running") {
    return run.lost ? "lost" : "running";
  }

  return run.state;
}

const stateBadges = {
  running: { bg: "primary", text: "Running" },
  lost: { bg: "warning", fg: "dark", text: "Lost contact" },
  succeeded: { bg: "success", text: "Succeeded" },
  failed: { bg: "danger", text: "Failed" },
  stopped: { bg: "secondary", text: "Stopped" },
};

/**
 * Shows the state of a run, image or folder, as a pill, with how far a
 * running one got when that is known.
 */
export function RunStateBadge({ run, percent, testId }) {
  const state = imageRunState(run);
  const badge = stateBadges[state] || { bg: "secondary", text: state };

  return (
    <Badge bg={badge.bg} text={badge.fg} data-testid={testId}>
      {badge.text}
      {state === "running" && percent !== null && percent !== undefined && " " + percent + "%"}
    </Badge>
  );
}

/** Shows the state of an image run as a pill; a running one shows how far it got. */
export function ImageRunBadge({ run }) {
  const percent = run.progress ? Math.floor(progressFraction(run.progress) * 100) : null;

  return <RunStateBadge run={run} percent={percent} testId={"image-run-state-" + run.host} />;
}

/**
 * Returns how long before the server listed the runs a time was, as "3
 * minutes ago": the server's clock, not the browser's, which may differ.
 */
export function agoOnServer(time, serverTime) {
  if (!time) {
    return "";
  }

  const ms = Math.max(new Date(serverTime || Date.now()).valueOf() - new Date(time).valueOf(), 0);

  return moment.duration(ms).humanize() + " ago";
}

/** Returns what a run is doing, or how it ended, in a sentence. */
export function imageRunDetails(run, bytesStringBase2) {
  const p = run.progress;
  const r = run.result;
  const volumes = (p?.volumes || r?.volumes || []).join(" ");

  switch (imageRunState(run)) {
    case "running":
    case "lost": {
      if (!p) {
        return "Imaging " + volumes + ".";
      }

      let text = "Imaging the disks holding " + volumes;
      if (p.disks > 1) {
        text += ", disk " + p.disk + " of " + p.disks;
      }
      if (p.partition > 0) {
        text +=
          ", partition " + p.partition + " of " + p.partitions + (p.partitionName ? " (" + p.partitionName + ")" : "");
      }
      if (p.bytesTotal > 0) {
        text +=
          ": " +
          sizeDisplayName(p.bytesDone, bytesStringBase2) +
          " of " +
          sizeDisplayName(p.bytesTotal, bytesStringBase2) +
          " of this disk done, " +
          sizeDisplayName(p.uploadedBytes || 0, bytesStringBase2) +
          " uploaded";
      }
      if (p.stopping) {
        text += "; stopping";
      }

      return text + ".";
    }

    case "succeeded": {
      const read = (r?.images || []).reduce((n, img) => n + (img.bytesRead || 0), 0);
      const count = (r?.images || []).length;

      return (
        "Imaged " +
        volumes +
        (count > 0
          ? " (" + count + (count === 1 ? " image, " : " images, ") + sizeDisplayName(read, bytesStringBase2) + " read)"
          : "") +
        "."
      );
    }

    case "stopped":
      return "Stopped while imaging " + volumes + "; what it uploaded is reused by the next image.";

    default:
      return r?.error || "Imaging " + volumes + " failed.";
  }
}

/** Returns whether a run is of another computer than the server's. */
function isOtherComputer(run, runs) {
  return run.host !== runs.localHost;
}

/**
 * Returns the key that dismisses the banner line of a failed or lost run:
 * it names that run, so that the next one to fail shows again.
 */
export function imageRunAlertKey(run) {
  return "run:" + run.host + "/" + run.user + ":" + imageRunState(run) + ":" + run.updatedAt;
}

/**
 * Returns the overdue disk of a computer whose image was due last, which
 * the banner tells of.
 */
function latestOverdueDisk(computer) {
  const overdue = (computer.disks || []).filter((d) => d.overdue && d.lastDue);

  return overdue.reduce((a, b) => (!a || new Date(b.lastDue) > new Date(a.lastDue) ? b : a), null);
}

/**
 * Returns the key that dismisses the banner line of an overdue computer: it
 * names the time the image was due, so that the next one missed shows again.
 */
export function overdueAlertKey(computer) {
  const d = latestOverdueDisk(computer);

  return "overdue:" + computer.host + "/" + computer.user + ":" + (d?.lastDue || "");
}

/**
 * Tells which image of a computer is overdue: "missed its image of C: due
 * Thu 11:00 PM (last image Fri, Dec 4)", in the browser's time zone.
 */
export function overdueText(computer) {
  const d = latestOverdueDisk(computer);
  if (!d) {
    return "an image is overdue.";
  }

  const volumes = d.volumes && d.volumes.length > 0 ? " of " + d.volumes.join(" ") : "";
  const last = d.latestImageTime ? "last image " + moment(d.latestImageTime).format("ddd, MMM D") : "no image yet";

  return "missed its image" + volumes + " due " + moment(d.lastDue).format("ddd LT") + " (" + last + ").";
}

function DismissButton({ testId, onDismiss }) {
  return (
    <button
      type="button"
      className="image-alert-dismiss"
      aria-label="Dismiss"
      title="Dismiss"
      data-testid={testId}
      onClick={onDismiss}
    >
      <FontAwesomeIcon icon={faXmark} />
    </button>
  );
}

/**
 * Tells on the Images tab what other computers' images need attention: a
 * run going, one that failed or lost contact, or an image overdue. The
 * server's own computer shows its run in its own progress banner. A failed
 * run or missed image can be dismissed: dismissed lists the keys of those
 * dismissed, and onDismiss is called with the key of one; without it, none
 * can be.
 */
export function ImageRunsBanner({ runs, overdue = [], bytesStringBase2, onShowAll, dismissed = [], onDismiss }) {
  const others = runs ? runs.runs.filter((r) => isOtherComputer(r, runs)) : [];
  const going = others.filter((r) => imageRunState(r) === "running");
  const trouble = others.filter(
    (r) => ["failed", "lost"].includes(imageRunState(r)) && !dismissed.includes(imageRunAlertKey(r)),
  );
  const missed = overdue.filter((c) => !dismissed.includes(overdueAlertKey(c)));

  if (going.length === 0 && trouble.length === 0 && missed.length === 0) {
    return null;
  }

  return (
    <Alert variant={trouble.length + missed.length > 0 ? "warning" : "info"} data-testid="image-runs-banner">
      {going.map((r) => (
        <div key={r.host + "/" + r.user}>
          <strong>{r.host}</strong> is creating an image: <ImageRunBadge run={r} />{" "}
          <span className="small">{imageRunDetails(r, bytesStringBase2)}</span>
        </div>
      ))}
      {trouble.map((r) => (
        <div key={r.host + "/" + r.user}>
          <strong>{r.host}</strong>: <ImageRunBadge run={r} />{" "}
          {imageRunState(r) === "lost"
            ? "its image run stopped reporting " + agoOnServer(r.updatedAt, runs.serverTime) + "."
            : "its last image run failed " + agoOnServer(r.updatedAt, runs.serverTime) + "."}
          {onDismiss && (
            <DismissButton testId={"dismiss-run-" + r.host} onDismiss={() => onDismiss(imageRunAlertKey(r))} />
          )}
        </div>
      ))}
      {missed.map((c) => (
        <div key={"overdue/" + c.host + "/" + c.user} data-testid={"image-overdue-" + c.host}>
          <strong>{c.host}</strong>: {overdueText(c)}
          {onDismiss && (
            <DismissButton testId={"dismiss-overdue-" + c.host} onDismiss={() => onDismiss(overdueAlertKey(c))} />
          )}
        </div>
      ))}
      <Button size="sm" variant="secondary" className="mt-2" onClick={onShowAll} data-testid="image-runs-details">
        Details
      </Button>
    </Alert>
  );
}

function ImageRunRow({ run, runs, showUser, bytesStringBase2 }) {
  const [showLog, setShowLog] = useState(false);
  const state = imageRunState(run);
  const key = run.host + "/" + run.user;

  return (
    <>
      <tr data-testid={"image-run-" + run.host}>
        <td className="col-source">
          <span className="source-name">
            {run.host}
            {run.host === runs.localHost && <span className="text-muted"> (this computer)</span>}
          </span>
          {showUser && <span className="source-path">{run.user}</span>}
        </td>
        <td className="col-time">
          <ImageRunBadge run={run} />
        </td>
        <td className={state === "failed" ? "text-danger" : undefined} data-testid={"image-run-details-" + run.host}>
          {imageRunDetails(run, bytesStringBase2)}
          {state === "lost" && (
            <div className="small text-muted">
              The computer may have lost power or its connection, or the run ended without recording how.
            </div>
          )}
        </td>
        <td className="col-time" title={moment(run.updatedAt).toLocaleString()}>
          {agoOnServer(run.updatedAt, runs.serverTime)}
        </td>
        <td className="col-actions">
          {(run.log || []).length > 0 && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => setShowLog(!showLog)}
              aria-expanded={showLog}
              aria-controls={"image-run-log-" + key}
              data-testid={"image-run-log-button-" + run.host}
            >
              {showLog ? "Hide Log" : "Log"}
            </Button>
          )}
        </td>
      </tr>
      {showLog && (
        <tr>
          <td colSpan={5}>
            <pre
              className="image-run-log small mb-0"
              id={"image-run-log-" + key}
              data-testid={"image-run-log-" + run.host}
            >
              {run.log.join("\n")}
            </pre>
          </td>
        </tr>
      )}
    </>
  );
}

/**
 * The Computers tab: the run going or the last image run of each computer
 * whose records the server's connection may read, with the end of its log.
 */
export function ImageRunsTab({ runs, bytesStringBase2 }) {
  if (!runs) {
    return (
      <Alert variant="info" data-testid="image-runs-unavailable">
        <FontAwesomeIcon icon={faInfoCircle} /> The server does not report image runs: it runs an older version of
        kopia.
      </Alert>
    );
  }

  if (runs.runs.length === 0) {
    return (
      <Alert variant="info" data-testid="image-runs-empty">
        <FontAwesomeIcon icon={faInfoCircle} /> No image runs are recorded yet. Computers record their runs from this
        version of kopia on. Through a repository server, you see the runs of the computers whose snapshots you may
        read.
      </Alert>
    );
  }

  const showUser = new Set(runs.runs.map((r) => r.user)).size > 1;

  return (
    <>
      <Table size="sm" hover className="image-runs" data-testid="image-runs">
        <thead>
          <tr>
            <th>Computer</th>
            <th>State</th>
            <th>Details</th>
            <th>Updated</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {runs.runs.map((r) => (
            <ImageRunRow
              key={r.host + "/" + r.user}
              run={r}
              runs={runs}
              showUser={showUser}
              bytesStringBase2={bytesStringBase2}
            />
          ))}
        </tbody>
      </Table>
      <p className="small text-muted">
        A running computer updates its record every 5 minutes. Through a repository server, you see the runs of the
        computers whose snapshots you may read.
      </p>
    </>
  );
}
