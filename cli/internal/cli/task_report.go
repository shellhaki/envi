package cli

import (
	"context"
	"os/exec"
	"sort"
	"time"
)

// How long start waits for a command to finish before answering "running". Clients often give up on a tool after a
// minute, so this stays short.
const taskPatience = 10 * time.Second

// taskState is one command this session started. Status is waiting (for a person), running, completed, failed or stopped.
type taskState struct {
	cmd      *exec.Cmd
	finished chan struct{} // closed once the command has ended
	Status   string
	ExitCode *int
	stopping bool
}

// taskReport is what an agent is told about a command. The notes are there because an agent that isn't told what is
// normal starts the command again, and a person has to answer again.
type taskReport struct {
	Task     string `json:"task,omitempty"`
	Status   string `json:"status"`
	ExitCode *int   `json:"exit_code,omitempty"`
	Note     string `json:"note,omitempty"`
}

const hiddenOutput = "Its output is hidden because it could contain secrets, so don't wait for it or start the command again to see it."

var taskNotes = map[string]string{
	"waiting":   "Waiting for a person to answer from the bell in the Envi dashboard. Don't start it again.",
	"running":   "It is running now. Check it with action status and the same command. Keep this session open: closing it stops the command. " + hiddenOutput,
	"completed": "It ran and finished successfully. " + hiddenOutput,
	"failed":    "It ran and ended with an error. " + hiddenOutput + " To find the cause, have it write a log without secret values to a file outside this folder. A new file inside it counts as changed code and needs approval again.",
	"stopped":   "You stopped it.",
	"not_started": "This session hasn't started it. Commands started in another session aren't listed here, and closing that " +
		"session stopped any that were still running. Don't start a deployment or other write again without checking what it did.",
}

// report must be called with the lock that guards the state held.
func (t *taskState) report(name string) taskReport {
	return taskReport{Task: name, Status: t.Status, ExitCode: t.ExitCode, Note: taskNotes[t.Status]}
}

// end records how the command finished. A command stopped by a signal has no exit code.
func (t *taskState) end(err error) {
	t.Status = "completed"
	if err != nil {
		t.Status = "failed"
	}
	if t.stopping {
		t.Status = "stopped"
	}
	if code := t.cmd.ProcessState.ExitCode(); code >= 0 {
		t.ExitCode = &code
	}
	close(t.finished)
}

// settle waits a moment, so that a short command is answered with its result.
func (t *taskState) settle(ctx context.Context, patience time.Duration) {
	select {
	case <-t.finished:
	case <-ctx.Done():
	case <-time.After(patience):
	}
}

// reportAll lists every command this session started in one environment. Call it with the lock held.
func reportAll(running map[[2]string]*taskState, environment string) []taskReport {
	all := []taskReport{}
	for id, state := range running {
		if id[0] == environment {
			all = append(all, state.report(id[1]))
		}
	}
	sort.Slice(all, func(i, j int) bool { return all[i].Task < all[j].Task })
	return all
}
