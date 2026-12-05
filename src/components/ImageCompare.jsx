import { faExclamationTriangle } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import axios from "axios";
import moment from "moment";
import React, { useCallback, useEffect, useRef, useState } from "react";
import Alert from "react-bootstrap/Alert";
import Button from "react-bootstrap/Button";
import Form from "react-bootstrap/Form";
import Modal from "react-bootstrap/Modal";
import ProgressBar from "react-bootstrap/ProgressBar";
import Spinner from "react-bootstrap/Spinner";
import Table from "react-bootstrap/Table";
import { sizeDisplayName } from "../utils/formatutils";
import { CLIEquivalent } from "./CLIEquivalent";

// A comparison runs on the server; the dialog asks how far it got this often.
export const imageCompareRefreshMillis = 2000;

export const compareSamples = [
  { value: 200, label: "Quick: 200 chunks" },
  { value: 1000, label: "Standard: 1,000 chunks" },
  { value: 5000, label: "Thorough: 5,000 chunks" },
];

// How many folders each volume lists.
const shownGroups = 15;

/** Returns the request for the comparison of two images. */
export function compareRequest(older, newer, sample, files, start) {
  return { older: older.id, newer: newer.id, sample, files, start };
}

/** Describes what a comparison that is not done is doing. */
export function compareProgressText(job) {
  switch (job.state) {
    case "queued":
      return "Waiting for another comparison to end.";
    case "running":
      if (!job.stage) {
        return "Starting.";
      }
      return (
        (job.volume ? job.volume + ": " : "") +
        job.stage +
        (job.total > 0 ? " (" + job.done + " of " + job.total + ")" : "") +
        "."
      );
    default:
      return "";
  }
}

function VolumeResult({ v, bytesStringBase2 }) {
  const size = (n) => sizeDisplayName(n, bytesStringBase2);
  const current = (v.blocks || []).find((b) => b.size === v.chunkSize)?.newBytes;

  return (
    <div className="mb-3" data-testid={"compare-volume-" + v.entryName}>
      <h6>
        {v.entryName}{" "}
        <span className="text-muted small">
          ({v.kind}, {v.chunks.toLocaleString()} chunks of {sizeDisplayName(v.chunkSize, true)})
        </span>
      </h6>
      <p className="mb-1">
        Unchanged {v.unchangedChunks.toLocaleString()}, moved {v.movedChunks.toLocaleString()}, new{" "}
        {v.newChunks.toLocaleString()} chunks ({size(v.newChunkBytes)}).
      </p>
      {v.newChunks > 0 && (
        <>
          <p className="mb-1">
            Compared {v.sampledChunks.toLocaleString()} of the new chunks ({size(v.sampledBytes)}): about{" "}
            <strong>{size(v.changedBytes)}</strong> of the new chunks changed, counted in 4 KiB units.
          </p>
          <Table size="sm" className="w-auto" data-testid={"compare-blocks-" + v.entryName}>
            <thead>
              <tr>
                <th>Chunk Size</th>
                <th className="col-num">New Data (est.)</th>
                <th className="col-num">vs Now</th>
                <th className="col-num">Chunk-List Entries</th>
              </tr>
            </thead>
            <tbody>
              {v.blocks.map((b) => (
                <tr key={b.size} className={b.size === v.chunkSize ? "table-active" : undefined}>
                  <td>{sizeDisplayName(b.size, true)}</td>
                  <td className="col-num">{size(b.newBytes)}</td>
                  <td className="col-num">{current > 0 ? Math.round((b.newBytes / current) * 100) + "%" : ""}</td>
                  <td className="col-num">{b.listEntries.toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </Table>
        </>
      )}
      {(v.groups || []).length > 0 && (
        <Table size="sm" data-testid={"compare-groups-" + v.entryName}>
          <thead>
            <tr>
              <th>Folder</th>
              <th className="col-num" title="Bytes of the folder's files that changed">
                Changed
              </th>
              <th className="col-num" title="The new chunk data the folder's changes caused">
                New Data Caused
              </th>
            </tr>
          </thead>
          <tbody>
            {v.groups.slice(0, shownGroups).map((g) => (
              <tr key={g.path}>
                <td className="text-break">{g.path}</td>
                <td className="col-num">{size(g.changedBytes)}</td>
                <td className="col-num">{size(g.chunkCost)}</td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
      {v.filesError && (
        <p className="small text-muted">
          <FontAwesomeIcon icon={faExclamationTriangle} /> Changes not attributed to folders: {v.filesError}
        </p>
      )}
    </div>
  );
}

/**
 * Compares an image with an older image of the same disk: which chunks hold
 * new data, about how much of them changed, what smaller chunks would have
 * stored, and the folders that caused it. The repository server compares
 * them, once for all of its clients, and keeps the comparison.
 *
 * @param {object} image the image to compare
 * @param {Array} older the older images of its disk, newest first
 */
export function ImageCompareDialog({ show, onHide, image, older, bytesStringBase2 }) {
  const [olderId, setOlderId] = useState(older[0]?.id || "");
  const [sample, setSample] = useState(compareSamples[1].value);
  const [files, setFiles] = useState(true);
  // the answer about the comparison asked for last, which is shown only
  // while it is the one the form asks for
  const [answer, setAnswer] = useState({ key: "", job: null, error: null });
  const timerRef = useRef(null);

  const base = older.find((o) => o.id === olderId);
  const key = [olderId, image.id, sample, files].join("/");

  const ask = useCallback(
    (start) => {
      if (!base) {
        return;
      }

      window.clearTimeout(timerRef.current);

      axios
        .post("/api/v1/images/compare", compareRequest(base, image, sample, files, start))
        .then((result) => {
          setAnswer({ key, job: result.data, error: null });

          if (["queued", "running"].includes(result.data.state)) {
            timerRef.current = window.setTimeout(() => ask(false), imageCompareRefreshMillis);
          }
        })
        .catch((e) => setAnswer({ key, job: null, error: e.response?.data?.error || e.message }));
    },
    [base, image, sample, files, key],
  );

  // a comparison worked out before shows at once
  useEffect(() => {
    ask(false);

    return () => window.clearTimeout(timerRef.current);
  }, [ask]);

  const job = answer.key === key ? answer.job : null;
  const error = answer.key === key ? answer.error : null;
  const going = job && ["queued", "running"].includes(job.state);
  const fraction = job?.total > 0 ? job.done / job.total : 0;

  return (
    <Modal show={show} onHide={onHide} size="xl" scrollable data-testid="image-compare-dialog">
      <Modal.Header closeButton>
        <Modal.Title>Compare Images</Modal.Title>
      </Modal.Header>
      <Modal.Body>
        <p>
          What changed in the image of {moment(image.startTime).format("L LT")} since an older image of the same disk.
          The repository server compares them, reading a sample of the new chunks from both images, and keeps the
          comparison for everyone who asks.
        </p>
        <Form className="mb-3">
          <Form.Group className="mb-2">
            <Form.Label htmlFor="compare-older">Older image</Form.Label>
            <Form.Select
              id="compare-older"
              size="sm"
              value={olderId}
              disabled={going}
              onChange={(e) => setOlderId(e.target.value)}
              data-testid="compare-older"
            >
              {older.map((o) => (
                <option key={o.id} value={o.id}>
                  {moment(o.startTime).format("L LT")}
                </option>
              ))}
            </Form.Select>
          </Form.Group>
          <Form.Group className="mb-2">
            <Form.Label htmlFor="compare-sample">Sample</Form.Label>
            <Form.Select
              id="compare-sample"
              size="sm"
              value={sample}
              disabled={going}
              onChange={(e) => setSample(Number(e.target.value))}
              data-testid="compare-sample"
            >
              {compareSamples.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </Form.Select>
            <Form.Text>Each chunk in the sample is read from both images, up to 4 MiB each.</Form.Text>
          </Form.Group>
          <Form.Check
            type="checkbox"
            id="compare-files"
            label="Attribute the changes to folders, which reads the MFT of each NTFS volume in both images"
            checked={files}
            disabled={going}
            onChange={(e) => setFiles(e.target.checked)}
            data-testid="compare-files"
          />
        </Form>
        {error && (
          <Alert variant="danger" data-testid="compare-error">
            {error}
          </Alert>
        )}
        {going && (
          <div className="mb-3" data-testid="compare-progress">
            <Spinner animation="border" size="sm" /> {compareProgressText(job)}
            {job.state === "running" && job.total > 0 && <ProgressBar className="mt-2" now={fraction * 100} />}
          </div>
        )}
        {job?.state === "failed" && (
          <Alert variant="danger" data-testid="compare-failed">
            The comparison failed: {job.error}
          </Alert>
        )}
        {job?.state === "done" && job.result && (
          <div data-testid="compare-result">
            <p className="small text-muted">
              Compared {moment(job.finishedAt).fromNow()}
              {job.startedAt &&
                job.finishedAt &&
                ", in " + moment.duration(moment(job.finishedAt).diff(job.startedAt)).humanize()}
              .
            </p>
            {(job.result.unmatched || []).map((u) => (
              <p key={u} className="small text-muted">
                Not compared: {u}
              </p>
            ))}
            {job.result.volumes.map((v) => (
              <VolumeResult key={v.entryName} v={v} bytesStringBase2={bytesStringBase2} />
            ))}
          </div>
        )}
        {base && (
          <CLIEquivalent
            command={"image compare " + base.id + " " + image.id + " --sample=" + sample + (files ? "" : " --no-files")}
          />
        )}
      </Modal.Body>
      <Modal.Footer>
        <Button
          variant="primary"
          disabled={!base || going || job?.state === "done"}
          onClick={() => ask(true)}
          data-testid="compare-start"
        >
          {job?.state === "failed" ? "Compare Again" : "Compare"}
        </Button>
        <Button variant="secondary" onClick={onHide}>
          Close
        </Button>
      </Modal.Footer>
    </Modal>
  );
}
