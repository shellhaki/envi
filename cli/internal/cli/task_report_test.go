package cli

import (
	"context"
	"os/exec"
	"strings"
	"testing"
	"time"
)

func runTask(t *testing.T, script string) *taskState {
	t.Helper()
	job := &taskState{cmd: exec.Command("sh", "-c", script), Status: "running", finished: make(chan struct{})}
	if err := job.cmd.Start(); err != nil {
		t.Fatal(err)
	}
	return job
}

func TestTaskReportGivesTheResult(t *testing.T) {
	for _, test := range []struct {
		script, status string
		code           int
	}{{"exit 0", "completed", 0}, {"exit 3", "failed", 3}} {
		job := runTask(t, test.script)
		job.end(job.cmd.Wait())
		got := job.report("job")
		if got.Status != test.status || got.ExitCode == nil || *got.ExitCode != test.code || !strings.Contains(got.Note, "output is hidden") {
			t.Errorf("%s: %+v", test.script, got)
		}
	}
}

func TestStoppedTaskIsNotAFailure(t *testing.T) {
	job := runTask(t, "sleep 30")
	job.stopping = true
	_ = job.cmd.Process.Kill()
	job.end(job.cmd.Wait())
	if got := job.report("job"); got.Status != "stopped" || got.ExitCode != nil {
		t.Errorf("%+v", got)
	}
}

func TestSettleDoesNotWaitForLongTasks(t *testing.T) {
	job := &taskState{Status: "running", finished: make(chan struct{})}
	began := time.Now()
	job.settle(context.Background(), 20*time.Millisecond)
	if time.Since(began) > 5*time.Second {
		t.Error("waited too long")
	}
	close(job.finished)
	job.settle(context.Background(), time.Hour)
}

func TestReportAllKeepsToOneEnvironment(t *testing.T) {
	running := map[[2]string]*taskState{{"dev", "b"}: {Status: "running"}, {"dev", "a"}: {Status: "completed"}, {"prod", "c"}: {Status: "running"}}
	all := reportAll(running, "dev")
	if len(all) != 2 || all[0].Task != "a" || all[1].Task != "b" {
		t.Errorf("%+v", all)
	}
}
