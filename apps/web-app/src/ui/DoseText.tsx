import { formatDose, type DoseSnapshot } from "@app/core";
import { useT } from "./i18n.tsx";

/** Mixed-direction dose tokens (`1.5`, `50 mcg/24h`, `1/8`) are isolated as LTR (SDD §13, M2-D4). */
export function DoseText({ snapshot }: { snapshot: DoseSnapshot }) {
  const { locale } = useT();
  const d = formatDose(locale, snapshot);
  if (d.latin) return <bdi dir="ltr">{`${d.amount} ${d.unit}`}</bdi>;
  return (
    <span>
      <bdi dir="ltr">{d.amount}</bdi> {d.unit}
    </span>
  );
}
