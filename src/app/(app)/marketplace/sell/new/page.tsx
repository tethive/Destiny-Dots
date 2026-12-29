import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { PageHeader } from "@/components/app/page-header";
import { ListingEditor } from "@/components/marketplace/seller-forms";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { getSetting } from "@/server/settings";

export const metadata: Metadata = { title: "New listing" };

export default async function NewListingPage() {
  const user = await requireUser("/marketplace/sell/new");
  const [profile, settings] = await Promise.all([db.sellerProfile.findUnique({ where: { userId: user.id } }), getSetting("marketplace")]);
  // An admin with no payout profile is listing on the platform's own behalf and
  // needs no payout details — see saveProject in @/server/actions/marketplace.
  const official = !profile && user.role === "admin";
  if (!profile && !official) redirect("/marketplace/sell");

  return (
    <div className="mx-auto max-w-6xl">
      <Link href="/marketplace/sell" className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Seller dashboard
      </Link>
      <PageHeader
        title={official ? "New official listing" : "New listing"}
        description={
          official
            ? "A Destiny Dots listing. It takes no commission and owes no payout, and it goes live as soon as you publish it rather than waiting for review."
            : "Start with the details. Once the draft exists you can add images and your source ZIP, then submit it for review."
        }
      />
      <ListingEditor project={null} limits={{ min: settings.minPriceInr, max: settings.maxPriceInr, commissionPct: official ? 0 : settings.commissionPct }} official={official} />
    </div>
  );
}
