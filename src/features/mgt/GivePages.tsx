import { Gift, HandCoins, Receipt } from "lucide-react";
import { Card, PageHeader } from "@/components/ui/misc";

/**
 * Give an Item and My Donations moved to the TKP Hub app (TKP review, Dec 2026):
 * members give items, tithes and offerings there, and see their giving history
 * and statements. Old web links and notifications land here and say where to go.
 */
export function GiveInAppPage() {
  const items = [
    { icon: <Gift className="size-5" />, title: "Give an item", body: "Food, clothes, furniture, equipment, or a gift for our pastors." },
    { icon: <HandCoins className="size-5" />, title: "Tithes and offerings", body: "Give once or every week or month, to the fund you choose." },
    { icon: <Receipt className="size-5" />, title: "My giving", body: "Your gifts, what happened to them, and your statements and receipts." },
  ];
  return (
    <div className="space-y-5">
      <PageHeader title="Give" />
      <Card>
        <p className="text-base font-bold text-ink">Giving is in the TKP Hub app.</p>
        <p className="mt-1 text-sm text-muted">Open the app and tap Give. Everything you gave before is there too.</p>
        <ul className="mt-5 grid auto-rows-fr gap-3 md:grid-cols-3">
          {items.map((x) => (
            <li key={x.title} className="flex h-full gap-3 rounded-2xl border border-line bg-cream-50 p-4">
              <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-maroon-100 text-maroon-700">{x.icon}</span>
              <span>
                <span className="block font-bold text-ink">{x.title}</span>
                <span className="block text-sm text-muted">{x.body}</span>
              </span>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
