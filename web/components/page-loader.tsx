import { BrandMark } from "./brand";
import styles from "./page-loader.module.css";

export default function PageLoader({ label = "Loading page", compact = false }: { label?: string; compact?: boolean }) {
  return (
    <div className={styles.loader} data-compact={compact || undefined} role="status" aria-label={label}>
      <svg viewBox="0 36 376 376" width="56" height="56" aria-hidden="true">
        <BrandMark />
      </svg>
    </div>
  );
}
