import Link from "next/link";
import styles from "./agents.module.css";

// AgentUsage is the free plan's counter on the agents page. Paid and
// self-hosted workspaces have no limit and show nothing.
export function AgentUsage({ used, limit }: { used: number; limit: number | null | undefined }) {
  if (limit == null) return null;
  const atLimit = used >= limit;
  return (
    <p className={styles.usage} data-at-limit={atLimit || undefined}>
      <span className={styles.usageDots} aria-hidden="true">
        {Array.from({ length: limit }, (_, i) => (
          <span key={i} data-filled={i < used || undefined} />
        ))}
      </span>
      <span>
        {used <= limit ? `${used} of ${limit} free agents` : `${used} agents · free plan includes ${limit}`}
      </span>
      {atLimit && (
        <Link href="/dashboard/billing" className={styles.usageUpgrade}>
          Upgrade
        </Link>
      )}
    </p>
  );
}

// AgentLimitBody is the soft wall shown instead of the create form when the
// free plan's agents are used up: upgrade, or free a slot first.
export function AgentLimitBody({
  used,
  limit,
  message,
  onClose,
}: {
  used: number;
  limit: number | null;
  message?: string;
  onClose: () => void;
}) {
  return (
    <div className={styles.limitBody}>
      <p>
        {limit == null
          ? "This workspace is at its free-plan agent limit."
          : used > limit
            ? `This workspace has ${used} agents and the free plan includes ${limit}. Existing agents keep working; new ones need an upgrade, or room made first.`
            : `You've used all ${limit} free agents in this workspace.`}
      </p>
      <p>
        Upgrade to Team for unlimited agents, or revoke or delete an agent you no longer use to free a slot.
      </p>
      {message && <p className={styles.limitMessage}>{message}</p>}
      <div className={styles.connectFooter}>
        <button type="button" className="button secondary" onClick={onClose}>
          Not now
        </button>
        <Link href="/dashboard/billing" className="button accent">
          Upgrade to Team
        </Link>
      </div>
    </div>
  );
}
