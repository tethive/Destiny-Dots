"use client";

import { useTransition } from "react";
import { Loader2, Play } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { startPackTest } from "@/server/actions/prep";

export function PackStartButton({ slug, name }: { slug: string; name: string }) {
  const [pending, start] = useTransition();

  return (
    <Button
      className="w-full"
      disabled={pending}
      onClick={() =>
        start(async () => {
          // Redirects on success, so only a failure returns here.
          const result = await startPackTest(slug);
          if (result && !result.ok) toast.error(result.error);
        })
      }
    >
      {pending ? <Loader2 className="mr-2 size-4 animate-spin" /> : <Play className="mr-2 size-4" />}
      Start {name}
    </Button>
  );
}
