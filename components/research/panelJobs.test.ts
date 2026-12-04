// The Research panel's background jobs across an unmount and remount, which React's Strict Mode does
// to every component under `next dev`: the jobs asked for after it must still run.

import { afterEach, describe, expect, it, vi } from "vitest";
import type { PanelJob, PanelMessage } from "@/lib/analytics/panel-jobs";

// One step of work per job, instead of its statistics.
vi.mock("@/lib/analytics/panel-jobs", () => ({
  panelRunner: () =>
    function* (job: PanelJob) {
      yield null;
      yield { kind: "main", key: job.key, ms: 0 } as unknown as PanelMessage;
    },
}));

const { PanelJobs, partId } = await import("./panelJobs");

const job = { kind: "main", key: "90" } as unknown as PanelJob;
const done = (client: InstanceType<typeof PanelJobs>) => client.getSnapshot().has(partId("main", "90"));

describe("the Research panel's background jobs", () => {
  let client: InstanceType<typeof PanelJobs>;
  afterEach(() => client.dispose());

  it("run once asked for", async () => {
    client = new PanelJobs();
    client.request([job]);
    await vi.waitFor(() => expect(done(client)).toBe(true));
  });

  it("run when the panel unmounts and mounts again before their first slice (Strict Mode)", async () => {
    client = new PanelJobs();
    client.request([job]);
    client.dispose();
    const heard = vi.fn();
    client.subscribe(heard);
    client.request([job]);
    await vi.waitFor(() => expect(done(client)).toBe(true));
    expect(heard).toHaveBeenCalled();
  });
});
