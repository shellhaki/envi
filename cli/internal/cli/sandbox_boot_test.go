package cli

import (
	"bytes"
	"strings"
	"testing"
)

const bootModel = `{"services":{"api":{
	"image":"demo:1",
	"ports":[{"target":80,"published":"80"}],
	"networks":{"default":null},
	"environment":{"PORT":"80","KEY":"base"},
	"depends_on":{"db":{"condition":"service_healthy"}},
	"healthcheck":{"test":["CMD-SHELL","curl localhost"],"interval":"1s"}}},
	"volumes":{"d":{"name":"proj_d"}}}`

func TestSandboxIsolate(t *testing.T) {
	gen, count, err := sandboxIsolate([]byte(bootModel), map[string]string{"KEY": "s3", "api.token": "t"})
	if err != nil {
		t.Fatalf("isolate failed: %v", err)
	}
	if count != 2 {
		t.Fatalf("want 2 services with the probe, got %d", count)
	}
	want := `networks:
  sandbox:
    internal: true
services:
  api:
    depends_on:
      db:
        condition: service_healthy
    environment:
      KEY: "${ENVI_SANDBOX_KEY}"
      PORT: "80"
      api.token: "${ENVI_SANDBOX_API_TOKEN}"
    healthcheck:
      interval: "1s"
      test:
        - CMD-SHELL
        - "curl localhost"
    image: demo:1
    networks:
      sandbox: null
  envi-probe:
    command:
      - sleep
      - infinity
    environment:
      KEY: "${ENVI_SANDBOX_KEY}"
      api.token: "${ENVI_SANDBOX_API_TOKEN}"
    image: busybox:1
    networks:
      sandbox: null
volumes:
  d: {}
`
	if gen != want {
		t.Fatalf("generated file differs:\n%s", gen)
	}
	if strings.Contains(gen, "s3") || strings.Contains(gen, "published") {
		t.Fatal("generated file holds a secret value or a published port")
	}
}

func TestSandboxIsolateRefuses(t *testing.T) {
	host := `{"services":{"api":{"image":"x","network_mode":"host"}}}`
	if _, _, err := sandboxIsolate([]byte(host), nil); err == nil || !strings.Contains(err.Error(), `"api"`) {
		t.Fatalf("want the service named in the host-network refusal, got %v", err)
	}
	priv := `{"services":{"api":{"image":"x","privileged":true}}}`
	if _, _, err := sandboxIsolate([]byte(priv), nil); err == nil || !strings.Contains(err.Error(), "privileged") {
		t.Fatalf("want a privileged refusal, got %v", err)
	}
	if _, _, err := sandboxIsolate([]byte(`{"services":{}}`), nil); err == nil {
		t.Fatal("want an error for a model with no services")
	}
}

func TestSandboxSecretRefs(t *testing.T) {
	refs, err := sandboxSecretRefs(map[string]string{"api.key": "1", "PORT": "2"})
	if err != nil {
		t.Fatal(err)
	}
	if refs["api.key"] != "ENVI_SANDBOX_API_KEY" || refs["PORT"] != "ENVI_SANDBOX_PORT" {
		t.Fatalf("bad refs: %v", refs)
	}
	if _, err := sandboxSecretRefs(map[string]string{"a-b": "1", "a_b": "2"}); err == nil {
		t.Fatal("want a collision error for names that sanitize the same")
	}
}

func TestSandboxBootDispatch(t *testing.T) {
	dir := t.TempDir()
	var out, errOut bytes.Buffer
	a := App{Out: &out, Err: &errOut}
	if code := a.sandboxBoot([]string{"boot", "--dir", dir}); code != ExitConfig {
		t.Fatalf("boot with no compose file exits %d, want config error", code)
	}
	if code := a.sandboxBoot([]string{"down", "--dir", dir}); code != ExitConfig {
		t.Fatalf("down with no state exits %d, want config error", code)
	}
	if code := a.sandboxBoot([]string{"exec", "--dir", dir}); code != ExitUsage {
		t.Fatalf("exec with no command exits %d, want usage", code)
	}
	if got, want := sandboxProjectName(dir), sandboxProjectName(dir); got != want || !strings.HasPrefix(got, "sandbox-") {
		t.Fatalf("project name unstable: %q", got)
	}
}
