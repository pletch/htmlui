import { faExclamationTriangle, faInfoCircle } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import axios from "axios";
import moment from "moment";
import React, { useCallback, useEffect, useState } from "react";
import Alert from "react-bootstrap/Alert";
import Badge from "react-bootstrap/Badge";
import Button from "react-bootstrap/Button";
import Table from "react-bootstrap/Table";
import { sizeDisplayName } from "../utils/formatutils";
import {
  ImageRunBadge,
  ImageRunsTab,
  agoOnServer,
  imageRunDetails,
  imageRunState,
  imageRunsRefreshMillis,
} from "./ImageRuns";

/**
 * Reads the summary of the computers that create images, which the
 * repository server works out for all of its clients, every
 * imageRunsRefreshMillis. It returns undefined until it is read, and null
 * when the server cannot summarize them, as servers older than the summary
 * cannot.
 */
export function useImageComputers() {
  const [computers, setComputers] = useState(undefined);

  const fetchComputers = useCallback(() => {
    axios
      .get("/api/v1/images/computers")
      .then((result) => setComputers(result.data))
      .catch(() => setComputers(null));
  }, []);

  useEffect(() => {
    fetchComputers();
    const interval = window.setInterval(fetchComputers, imageRunsRefreshMillis);
    return () => window.clearInterval(interval);
  }, [fetchComputers]);

  return computers;
}

/** Describes when a scheduled disk is imaged, e.g. "every day at 02:00". */
export function scheduledText(s) {
  return (s.days && s.days.length > 0 ? "on " + s.days.join(", ") : "every day") + " at " + s.at;
}

/** Returns how long after the server's time a time is, as "in 3 hours". */
export function inOnServer(time, serverTime) {
  const ms = Math.max(new Date(time).valueOf() - new Date(serverTime || Date.now()).valueOf(), 0);

  return "in " + moment.duration(ms).humanize();
}

/** Returns the overdue disks of the computers other than the server's. */
export function overdueComputers(computers) {
  if (!computers) {
    return [];
  }

  return computers.computers.filter((c) => c.overdue && c.host !== computers.localHost);
}

function DiskLine({ disk, schedule, serverTime, bytesStringBase2 }) {
  const volumes = disk.volumes.length > 0 ? disk.volumes.join(" ") : "Disk";
  const testId = "computer-disk-" + (disk.volumes[0] || disk.latestImageId || "");

  return (
    <div className={"computer-disk" + (disk.overdue ? " text-danger" : "")} data-testid={testId}>
      <strong>{volumes}</strong>{" "}
      {disk.latestImageTime ? (
        <span title={moment(disk.latestImageTime).toLocaleString()}>
          last image {agoOnServer(disk.latestImageTime, serverTime)}
          {disk.latestBytesRead !== undefined &&
            " (" + sizeDisplayName(disk.latestBytesRead, bytesStringBase2) + " read)"}
          {", " + disk.images + (disk.images === 1 ? " image" : " images")}
        </span>
      ) : (
        <span>no image yet</span>
      )}
      {disk.scheduled ? (
        <span className="text-muted">
          {" · "}imaged {scheduledText(disk.scheduled)}
          {schedule?.paused
            ? " (paused)"
            : disk.nextDue && (
                <span title={moment(disk.nextDue).toLocaleString()}>, next {inOnServer(disk.nextDue, serverTime)}</span>
              )}
        </span>
      ) : (
        <span className="text-muted">{" · "}not scheduled</span>
      )}
      {disk.overdue && (
        <Badge
          bg="danger"
          className="ms-2"
          title={"Due " + moment(disk.lastDue).toLocaleString()}
          data-testid="disk-overdue"
        >
          <FontAwesomeIcon icon={faExclamationTriangle} /> Overdue: due {agoOnServer(disk.lastDue, serverTime)}
        </Badge>
      )}
    </div>
  );
}

function ComputerRow({ computer, computers, showUser, bytesStringBase2 }) {
  const [showLog, setShowLog] = useState(false);
  const run = computer.run;
  const key = computer.host + "/" + computer.user;
  const serverTime = computers.serverTime;

  return (
    <>
      <tr data-testid={"computer-" + computer.host}>
        <td className="col-source">
          <span className="source-name">
            {computer.host}
            {computer.host === computers.localHost && <span className="text-muted"> (this computer)</span>}
          </span>
          {showUser && <span className="source-path">{computer.user}</span>}
          {computer.overdue && (
            <Badge bg="danger" className="mt-1" data-testid={"computer-overdue-" + computer.host}>
              Image overdue
            </Badge>
          )}
        </td>
        <td>
          {computer.disks.map((d) => (
            <DiskLine
              key={(d.source?.path || "") + d.volumes.join(",")}
              disk={d}
              schedule={computer.schedule}
              serverTime={serverTime}
              bytesStringBase2={bytesStringBase2}
            />
          ))}
          {computer.disks.length === 0 && <span className="text-muted">No images yet.</span>}
          {!computer.schedule && (
            <div className="small text-muted">
              No schedule recorded: the computer creates images only when asked, or its schedule was installed by an
              older kopia and is recorded at its next image.
            </div>
          )}
        </td>
        <td className={run && imageRunState(run) === "failed" ? "text-danger" : undefined}>
          {run ? (
            <>
              <ImageRunBadge run={run} />{" "}
              <span className="small" title={moment(run.updatedAt).toLocaleString()}>
                {agoOnServer(run.updatedAt, serverTime)}
              </span>
              <div className="small" data-testid={"computer-run-" + computer.host}>
                {imageRunDetails(run, bytesStringBase2)}
              </div>
            </>
          ) : (
            <span className="text-muted">No run recorded.</span>
          )}
        </td>
        <td className="col-actions">
          {(run?.log || []).length > 0 && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => setShowLog(!showLog)}
              aria-expanded={showLog}
              aria-controls={"computer-log-" + key}
              data-testid={"computer-log-button-" + computer.host}
            >
              {showLog ? "Hide Log" : "Log"}
            </Button>
          )}
        </td>
      </tr>
      {showLog && (
        <tr>
          <td colSpan={4}>
            <pre
              className="image-run-log small mb-0"
              id={"computer-log-" + key}
              data-testid={"computer-log-" + computer.host}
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
 * The Computers tab: each computer that creates images, with its disks, when
 * each was last imaged and is next due, and its last image run. The
 * repository server works it out for all of its clients. With a server too
 * old to summarize the computers, it lists the image runs.
 */
export function ImageComputersTab({ computers, runs, bytesStringBase2 }) {
  if (computers === undefined) {
    return null;
  }

  if (computers === null) {
    return <ImageRunsTab runs={runs} bytesStringBase2={bytesStringBase2} />;
  }

  if (computers.computers.length === 0) {
    return (
      <Alert variant="info" data-testid="computers-empty">
        <FontAwesomeIcon icon={faInfoCircle} /> No computers have created images yet. Through a repository server, you
        see the computers whose snapshots you may read.
      </Alert>
    );
  }

  const showUser = new Set(computers.computers.map((c) => c.user)).size > 1;

  return (
    <>
      <Table size="sm" hover className="image-computers" data-testid="image-computers">
        <thead>
          <tr>
            <th>Computer</th>
            <th>Disks</th>
            <th>Last Run</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {computers.computers.map((c) => (
            <ComputerRow
              key={c.host + "/" + c.user}
              computer={c}
              computers={computers}
              showUser={showUser}
              bytesStringBase2={bytesStringBase2}
            />
          ))}
        </tbody>
      </Table>
      <p className="small text-muted">
        An image is overdue when none was created within 3 hours of the time its schedule set. The repository server
        works this out from the images and the schedules the computers record. A running computer updates its run every
        5 minutes. Through a repository server, you see the computers whose snapshots you may read.
      </p>
    </>
  );
}
