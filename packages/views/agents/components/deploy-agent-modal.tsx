"use client";

import { useState } from "react";
import { Send } from "@multica/ui/icons";
import { toast } from "sonner";
import { useQuery } from "@tanstack/react-query";
import type { Agent } from "@multica/core/types";
import { useCopyAgent } from "@multica/core/agents";
import { workspaceListOptions } from "@multica/core/workspace/queries";
import { Button } from "@multica/ui/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@multica/ui/components/ui/dialog";
import { Input } from "@multica/ui/components/ui/input";
import { Label } from "@multica/ui/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@multica/ui/components/ui/select";
import { useT } from "../../i18n";

interface DeployAgentModalProps {
  agent: Agent;
  currentWorkspaceId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function DeployAgentModal({
  agent,
  currentWorkspaceId,
  open,
  onOpenChange,
}: DeployAgentModalProps) {
  const { t } = useT("agents");
  const [targetSlug, setTargetSlug] = useState("");
  const [name, setName] = useState(agent.name);

  const { data: workspaces = [] } = useQuery(workspaceListOptions());
  const copyAgent = useCopyAgent();

  const otherWorkspaces = workspaces.filter((w) => w.id !== currentWorkspaceId);

  const handleDeploy = () => {
    if (!targetSlug) return;
    copyAgent.mutate(
      {
        agentId: agent.id,
        targetWorkspaceSlug: targetSlug,
        name: name !== agent.name ? name : undefined,
      },
      {
        onSuccess: () => {
          toast.success(t(($) => $.deploy_modal.toast_success, { slug: targetSlug }));
          onOpenChange(false);
        },
        onError: () => {
          toast.error(t(($) => $.deploy_modal.toast_error));
        },
      },
    );
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t(($) => $.deploy_modal.title)}</DialogTitle>
          <DialogDescription>{t(($) => $.deploy_modal.description)}</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-4 py-2">
          <div className="flex flex-col gap-1.5">
            <Label>{t(($) => $.deploy_modal.target_workspace_label)}</Label>
            <Select value={targetSlug} onValueChange={(v) => setTargetSlug(v ?? "")} items={otherWorkspaces.map((w) => ({ label: w.name, value: w.slug }))}>
              <SelectTrigger>
                <SelectValue placeholder={t(($) => $.deploy_modal.target_workspace_placeholder)} />
              </SelectTrigger>
              <SelectContent>
                {otherWorkspaces.map((w) => (
                  <SelectItem key={w.id} value={w.slug}>
                    {w.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label>{t(($) => $.deploy_modal.name_label)}</Label>
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={agent.name}
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t(($) => $.deploy_modal.cancel)}
          </Button>
          <Button onClick={handleDeploy} disabled={!targetSlug || copyAgent.isPending}>
            <Send className="h-4 w-4" />
            {copyAgent.isPending ? t(($) => $.deploy_modal.deploying) : t(($) => $.deploy_modal.deploy)}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
