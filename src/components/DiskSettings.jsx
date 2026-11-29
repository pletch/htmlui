import axios from "axios";
import React, { useEffect, useState } from "react";
import Alert from "react-bootstrap/Alert";
import Button from "react-bootstrap/Button";
import Modal from "react-bootstrap/Modal";
import PropTypes from "prop-types";
import { Link } from "react-router";
import { DiskRetention } from "./ImageRetention";

/**
 * Returns the access rule command that lets a client of a repository server
 * read every computer's policies.
 */
export function policyReadRule(user) {
  return "kopia server acl add --user " + user + " --access READ --target type=policy";
}

/**
 * Tells, for a disk of another computer, that a repository server shows its
 * settings only if its access rules allow: one that does not leaves them out
 * as if none were set, so the empty fields may not be what applies.
 */
export function OtherComputerHint({ source }) {
  const [status, setStatus] = useState(null);

  useEffect(() => {
    axios
      .get("/api/v1/repo/status")
      .then((result) => setStatus(result.data))
      .catch(() => setStatus(null));
  }, []);

  if (!status?.apiServerURL || !status.hostname || source.host === status.hostname) {
    return null;
  }

  const user = status.username + "@" + status.hostname;

  return (
    <Alert variant="info" className="small" data-testid="disk-settings-acl-hint">
      This disk belongs to <strong>{source.host}</strong>. Through a repository server you see its settings only if the
      server lets <strong>{user}</strong> read that computer&apos;s policies; otherwise the fields below are empty and
      show the defaults, whatever {source.host} has set. To allow it, run on the server:
      <pre className="mt-2 mb-0">
        <code>{policyReadRule(user)}</code>
      </pre>
    </Alert>
  );
}

OtherComputerHint.propTypes = {
  source: PropTypes.object.isRequired,
};

/**
 * The settings of one disk's images, opened from the disk's group on the
 * Images tab: what its own policy sets, which overrides this computer's
 * settings and the repository defaults.
 */
export function DiskSettings({ source, title, children, onHide }) {
  return (
    <Modal show={!!source} onHide={onHide} size="lg" data-testid="disk-settings">
      <Modal.Header closeButton>
        <Modal.Title>{title} Settings</Modal.Title>
      </Modal.Header>
      {source && (
        <Modal.Body>
          {children}
          <h5>Retention</h5>
          <OtherComputerHint source={source} />
          <p className="text-muted">
            Which images of this disk are kept. Every image run applies it when it ends, and the space of the images it
            deletes is freed when the repository&apos;s full maintenance runs. Empty settings use this computer&apos;s
            settings, or else the{" "}
            <Link to="/repo?tab=defaults" onClick={onHide}>
              repository defaults
            </Link>
            . Keep weekly and monthly images too, to be able to go back to before an infection that waited to strike.
          </p>
          <DiskRetention source={source} />
        </Modal.Body>
      )}
      <Modal.Footer>
        <Button size="sm" variant="secondary" onClick={onHide}>
          Close
        </Button>
      </Modal.Footer>
    </Modal>
  );
}

DiskSettings.propTypes = {
  source: PropTypes.object,
  title: PropTypes.string,
  children: PropTypes.node,
  onHide: PropTypes.func.isRequired,
};
