package cli

import (
	"context"
	"errors"
	"fmt"
	"io"
	"strings"

	projectctx "shellhaki/envi/internal/cli/project"
)

// CreateProject creates a project in the caller's personal organization. A
// local project stores only a sealed file-encryption key in Envi; its secret
// values stay in CLI-encrypted .env files (see envfile.go).
func CreateProject(ctx context.Context, c Client, name string, local bool, out io.Writer) error {
	name = strings.TrimSpace(name)
	if name == "" {
		return errors.New("give the project a name. Run: envi project create <name>")
	}
	var me struct{ OrganizationID string }
	if e := c.Do(ctx, "GET", "/me", nil, &me); e != nil {
		return e
	}
	if me.OrganizationID == "" {
		return errors.New("no organization found for this account; sign in again: envi auth")
	}
	body := map[string]string{"org_id": me.OrganizationID, "name": name}
	if local {
		body["kind"] = "local"
	}
	var p struct{ ID, Name string }
	if e := c.Do(ctx, "POST", "/projects", body, &p); e != nil {
		return e
	}
	if local {
		fmt.Fprintf(out, "Created local project %s (%s). Envi stores only its encryption key — encrypt files with: envi encrypt\n", p.Name, p.ID)
		return nil
	}
	fmt.Fprintf(out, "Created project %s (%s)\n", p.Name, p.ID)
	return nil
}

// CreateEnv adds an environment to a project.
func CreateEnv(ctx context.Context, c Client, dir, projectName, envName string, production bool, out io.Writer) error {
	envName = strings.TrimSpace(envName)
	if envName == "" {
		return errors.New("give the environment a name. Run: envi env create <name>")
	}
	id, label, e := resolveProject(ctx, c, dir, projectName)
	if e != nil {
		return e
	}
	var v struct{ ID, Name string }
	if e = c.Do(ctx, "POST", "/projects/"+id+"/environments", map[string]any{"name": envName, "is_production": production}, &v); e != nil {
		return e
	}
	tag := ""
	if production {
		tag = " [production]"
	}
	fmt.Fprintf(out, "Created environment %s (%s) in %s%s\n", v.Name, v.ID, label, tag)
	return nil
}

// resolveProject uses the named project, or the one in envi.toml.
func resolveProject(ctx context.Context, c Client, dir, name string) (id, label string, err error) {
	name = strings.TrimSpace(name)
	if name == "" {
		x, e := projectctx.Load(dir)
		if e != nil {
			return "", "", errors.New("no project given; pass --project <name>, or connect this folder first: envi init")
		}
		return x.Project.ID, x.Project.Name, nil
	}
	var ps []struct{ ID, Name string }
	if e := c.Do(ctx, "GET", "/projects", nil, &ps); e != nil {
		return "", "", e
	}
	for _, p := range ps {
		if p.Name == name {
			return p.ID, p.Name, nil
		}
	}
	return "", "", fmt.Errorf("no project named %q that you can see; check the name, or create it: envi project create %s", name, name)
}
