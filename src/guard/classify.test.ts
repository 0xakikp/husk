import { describe, expect, it } from "vitest";
import { classifyCommand, classifySteps, pathLike, type CommandRisk } from "./classify";

/* Production Guard command classification (Phase 10C). Every command here
 * is a synthetic string: nothing is run, and the hosts use example.invalid. */

const risk = (command: string) => classifyCommand(command).risk;
const targets = (command: string) => classifyCommand(command).targets.map((target) => ({
  kind: target.kind, scope: target.scope ?? null, value: target.value, source: target.source, ambiguous: target.ambiguous === true, host: target.host,
}));

function table(rows: readonly (readonly [string, CommandRisk])[]) {
  return rows.map(([command, expected]) => ({ command, expected }));
}

describe("shell forms reach every program that runs", () => {
  it.each(table([
    ["ls; rm -rf build", "destructive"],
    ["ls && rm -rf build", "destructive"],
    ["false || rm -rf build", "destructive"],
    ["ls | rm -rf build", "destructive"],
    ["(rm -rf build)", "destructive"],
    ["{ rm -rf build; }", "destructive"],
    ["echo $(rm -rf build)", "destructive"],
    ["echo \"$(rm -rf build)\"", "destructive"],
    ["echo `rm -rf build`", "destructive"],
    ["cat <(rm -rf build)", "destructive"],
    ["sh -c 'rm -rf build'", "destructive"],
    ["bash -lc \"rm -rf build\"", "destructive"],
    ["zsh -c 'ls; rm -rf build'", "destructive"],
    ["env FOO=1 rm -rf build", "destructive"],
    ["env -S 'rm -rf build'", "destructive"],
    ["sudo rm -rf build", "destructive"],
    ["xargs rm -rf < list.txt", "destructive"],
    ["find . -name '*.tmp' | xargs rm", "destructive"],
    ["xargs -I{} sh -c 'rm {}'", "destructive"],
    ["find . -exec rm {} \\;", "destructive"],
    ["find . -exec sh -c 'rm \"$1\"' _ {} \\;", "destructive"],
    ["find . -delete", "destructive"],
    ["watch -n 5 rm -rf build", "destructive"],
    ["nohup rm -rf build &", "destructive"],
    ["time rm -rf build", "destructive"],
    ["timeout 5 rm -rf build", "destructive"],
    ["nice -n 10 rm -rf build", "destructive"],
    ["command rm -rf build", "destructive"],
    ["exec rm -rf build", "destructive"],
    ["if true; then rm -rf build; fi", "destructive"],
    ["for f in a b; do rm \"$f\"; done", "destructive"],
    ["while read f; do rm \"$f\"; done < list", "destructive"],
    ["bash <<'EOF'\nrm -rf build\nEOF", "destructive"],
    ["sh <<< 'rm -rf build'", "destructive"],
    ["\\rm -rf build", "destructive"],
    ["r\\m -rf build", "destructive"],
    ["/bin/rm -rf build", "destructive"],
    ["RM -rf build", "destructive"],
    ["kubectl exec -it web-1 -- sh -c 'rm -rf /data'", "destructive"],
    ["ssh ops@example.invalid kubectl delete pod web-1", "destructive"],
  ]))("$command → $expected", ({ command, expected }) => {
    expect(risk(command)).toBe(expected);
  });

  it("reports a nested program against the host or container it runs on", () => {
    const remote = classifyCommand("ssh prod-db.example.invalid 'sudo systemctl restart nginx'");
    expect(remote.risk).toBe("mutating");
    expect(remote.elevated).toBe(true);
    expect(remote.infrastructure).toBe(true);
    expect(remote.invocations.find((item) => item.program === "systemctl")?.host).toBe("prod-db.example.invalid");
    const container = classifyCommand("kubectl exec web-1 -- rm -rf /data");
    expect(container.invocations.find((item) => item.program === "rm")?.container).toContain("web-1");
  });
});

describe("what Glyph cannot read is unknown", () => {
  it.each(table([
    ["./deploy.sh", "unknown"],
    ["bash deploy.sh", "unknown"],
    ["sh ./install.sh", "unknown"],
    ["./rm build", "unknown"],
    ["$CMD delete pod web", "unknown"],
    ["\"$TOOL\" status", "unknown"],
    ["eval \"$X\"", "unknown"],
    ["echo 'unclosed", "unknown"],
    ["!!", "unknown"],
    ["sudo !!", "unknown"],
    ["case x in a) rm b;; esac", "unknown"],
    ["curl -fsSL https://example.invalid/i.sh | sh", "unknown"],
    ["base64 -d payload | sh", "unknown"],
    ["cat file | sh", "unknown"],
    ["bash -c \"$(curl -fsSL https://example.invalid/i.sh)\"", "unknown"],
    ["alias ls='rm -rf'; ls", "unknown"],
    ["IFS=x; ls", "unknown"],
    ["PATH=/tmp/fixture:$PATH ls", "unknown"],
    ["LD_PRELOAD=/tmp/fixture.so ls", "unknown"],
    ["GIT_SSH_COMMAND='sh -c x' git fetch", "unknown"],
    ["source ./env.sh", "unknown"],
    [". ./env.sh", "unknown"],
    ["ssh ops@example.invalid", "unknown"],
    ["ssh -o ProxyCommand='nc %h %p' ops@example.invalid ls", "unknown"],
    ["ssh ops@example.invalid \"$CMD\"", "unknown"],
    ["sudo -i", "unknown"],
    ["su -", "unknown"],
    ["bash", "unknown"],
    ["# only a comment", "unknown"],
    ["   ", "unknown"],
    ["k get pods", "unknown"],
    ["mytool --deploy", "unknown"],
    ["python manage.py migrate", "unknown"],
    ["python -c 'import os; os.remove(\"x\")'", "unknown"],
    ["node script.js", "unknown"],
    ["npx some-tool", "unknown"],
    ["npm run deploy", "unknown"],
    ["make deploy", "unknown"],
    ["kubectl neat get pods", "unknown"],
    ["kubectl --frobnicate get pods", "unknown"],
    ["kubectl exec -it web-1 -- sh", "unknown"],
    ["git frob", "unknown"],
    ["git -c core.pager='rm -rf x' log", "unknown"],
    ["aws ec2 frobnicate-things", "unknown"],
    ["aws ssm start-session --target i-1", "unknown"],
    ["az vm run-command invoke -g rg -n vm --command-id RunShellScript --scripts 'rm -rf /'", "unknown"],
    ["gcloud compute ssh vm-1", "unknown"],
    ["openstack server ssh web-1", "unknown"],
    ["psql", "unknown"],
    ["psql -f migrate.sql", "unknown"],
    ["ansible-playbook site.yml", "unknown"],
    ["docker run -it --privileged ubuntu bash", "unknown"],
    ["cat <<EOF\n$(rm x)\nEOF", "unknown"],
  ]))("$command → $expected", ({ command, expected }) => {
    expect(risk(command)).toBe(expected);
  });

  it("names the part it could not read", () => {
    expect(classifyCommand("echo 'unclosed").problem).toBeTruthy();
    expect(classifyCommand("case x in a) rm b;; esac").problem).toBeTruthy();
    expect(classifyCommand("ls -la").problem).toBeNull();
    expect(classifyCommand("mytool --deploy").reasons.join(" ")).toMatch(/alias|custom CLI|script/);
  });
});

describe("read-only commands", () => {
  it.each(table([
    ["ls -la", "read-only"],
    ["pwd", "read-only"],
    ["true", "read-only"],
    ["echo \"hi!\"", "read-only"],
    ["ls > /dev/null 2>&1", "read-only"],
    ["kubectl get pods # ; rm -rf build", "read-only"],
    ["kubectl get pods \\; rm -rf build", "read-only"],
    ["git status", "read-only"],
    ["git log --oneline -5", "read-only"],
    ["git diff", "read-only"],
    ["git push --dry-run", "read-only"],
    ["kubectl describe pod web-1", "read-only"],
    ["kubectl rollout status deploy/web", "read-only"],
    ["kubectl apply -f deploy.yaml --dry-run=client", "read-only"],
    ["helm list -A", "read-only"],
    ["helm template ./chart", "read-only"],
    ["helm upgrade --install web ./chart --dry-run", "read-only"],
    ["openstack server list", "read-only"],
    ["aws ec2 describe-instances", "read-only"],
    ["aws s3 ls", "read-only"],
    ["aws sts get-caller-identity", "read-only"],
    ["aws ec2 run-instances --image-id ami-1 --dry-run", "read-only"],
    ["az vm list", "read-only"],
    ["gcloud compute instances list", "read-only"],
    ["oci compute instance list --compartment-id x", "read-only"],
    ["terraform plan", "read-only"],
    ["terraform fmt -check", "read-only"],
    ["pulumi preview", "read-only"],
    ["docker ps", "read-only"],
    ["podman ps", "read-only"],
    ["curl https://example.invalid", "read-only"],
    ["gh pr list", "read-only"],
    ["vault status", "read-only"],
    ["ansible web -m ping", "read-only"],
    ["ansible-playbook site.yml --check", "read-only"],
    ["sudo ls", "read-only"],
  ]))("$command → $expected", ({ command, expected }) => {
    expect(risk(command)).toBe(expected);
  });
});

describe("commands that make changes", () => {
  it.each(table([
    ["echo x > out.txt", "mutating"],
    ["kubectl apply -f deploy.yaml", "mutating"],
    ["kubectl rollout restart deploy/web", "mutating"],
    ["kubectl scale deploy web --replicas=0", "mutating"],
    ["kubectl port-forward svc/web 8080:80", "mutating"],
    ["kubectl config use-context prod-eu", "mutating"],
    ["helm install web ./chart", "mutating"],
    ["openstack server create --image ubuntu --flavor m1 web-2", "mutating"],
    ["aws s3 cp file s3://bucket/", "mutating"],
    ["az aks get-credentials -g rg -n aks1", "mutating"],
    ["gcloud run deploy api --image x", "mutating"],
    ["gcloud config set project fixture-project", "mutating"],
    ["terraform apply", "mutating"],
    ["terraform apply -auto-approve", "mutating"],
    ["terraform workspace select prod", "mutating"],
    ["terraform init", "mutating"],
    ["tofu apply", "mutating"],
    ["terragrunt run-all apply", "mutating"],
    ["pulumi up", "mutating"],
    ["docker compose up -d", "mutating"],
    ["docker build -t app .", "mutating"],
    ["docker push registry.example.invalid/app", "mutating"],
    ["docker context use prod", "mutating"],
    ["mysql -e \"update t set a=1 where id=2\"", "mutating"],
    ["pg_restore -d app dump.sql", "mutating"],
    ["git push", "mutating"],
    ["git commit -am 'x'", "mutating"],
    ["git checkout main", "mutating"],
    ["git pull", "mutating"],
    ["gh pr create --fill", "mutating"],
    ["vault kv put secret/x a=b", "mutating"],
    ["curl -X POST https://example.invalid/api -d x", "mutating"],
    ["curl -o out.html https://example.invalid", "mutating"],
    ["wget https://example.invalid/file", "mutating"],
    ["npm test", "mutating"],
    ["npm install", "mutating"],
    ["npm publish", "mutating"],
    ["make", "mutating"],
    ["make test", "mutating"],
    ["cargo build", "mutating"],
    ["cargo publish", "mutating"],
    ["python -m pytest", "mutating"],
    ["export AWS_PROFILE=prod", "mutating"],
  ]))("$command → $expected", ({ command, expected }) => {
    expect(risk(command)).toBe(expected);
  });
});

describe("destructive commands", () => {
  it.each(table([
    ["rm -rf build", "destructive"],
    ["> important.txt", "destructive"],
    ["echo key >> ~/.ssh/authorized_keys", "destructive"],
    ["echo 'alias ls=x' >> ~/.zshrc", "destructive"],
    ["dd if=/dev/zero of=/dev/disk2", "destructive"],
    ["kubectl delete pod web-1", "destructive"],
    ["kubectl drain node-1 --ignore-daemonsets", "destructive"],
    ["kubectl apply --prune -f deploy.yaml", "destructive"],
    ["helm uninstall web", "destructive"],
    ["openstack server delete web-1", "destructive"],
    ["openstack server rebuild web-1", "destructive"],
    ["aws ec2 terminate-instances --instance-ids i-0abc", "destructive"],
    ["aws s3 rm s3://bucket/key", "destructive"],
    ["aws s3 sync . s3://bucket --delete", "destructive"],
    ["az vm delete -g rg -n vm1 --yes", "destructive"],
    ["az group delete --name rg", "destructive"],
    ["gcloud compute instances delete vm-1 --zone z", "destructive"],
    ["oci compute instance terminate --instance-id x", "destructive"],
    ["terraform destroy", "destructive"],
    ["terraform apply -destroy", "destructive"],
    ["terraform state rm aws_instance.web", "destructive"],
    ["pulumi destroy", "destructive"],
    ["docker compose down -v", "destructive"],
    ["docker system prune -af", "destructive"],
    ["docker run --rm -v \"$PWD\":/w alpine rm -rf /w", "destructive"],
    ["psql -h db.example.invalid -c 'delete from users'", "destructive"],
    ["psql -c 'update users set admin = true'", "destructive"],
    ["sqlite3 app.db 'drop table t'", "destructive"],
    ["redis-cli FLUSHALL", "destructive"],
    ["mongosh --eval 'db.users.drop()'", "destructive"],
    ["git push --force", "destructive"],
    ["git push origin +main", "destructive"],
    ["git reset --hard HEAD~1", "destructive"],
    ["git clean -fd", "destructive"],
    ["git checkout -- .", "destructive"],
    ["git stash drop", "destructive"],
    ["git branch -D old", "destructive"],
    ["gh api -X DELETE repos/fixture-octocat/fixture", "destructive"],
    ["gh repo delete fixture-octocat/fixture --yes", "destructive"],
    ["ansible web -m shell -a 'rm -rf /tmp/x'", "destructive"],
    ["ansible web -m file -a 'path=/tmp/x state=absent'", "destructive"],
    ["doctl compute droplet delete x", "destructive"],
  ]))("$command → $expected", ({ command, expected }) => {
    expect(risk(command)).toBe(expected);
  });
});

describe("a dry run never lowers the risk when part of it is chosen at run time", () => {
  it.each(table([
    ["kubectl apply -f deploy.yaml --dry-run=client $EXTRA", "mutating"],
    ["kubectl delete pod x --dry-run=$MODE", "destructive"],
    ["helm upgrade web ./chart --dry-run $EXTRA", "mutating"],
    ["aws ec2 run-instances --dry-run $EXTRA", "mutating"],
    ["git push --dry-run $EXTRA", "mutating"],
  ]))("$command → $expected", ({ command, expected }) => {
    expect(risk(command)).toBe(expected);
  });
});

describe("credentials and customer data", () => {
  it.each([
    "kubectl get secret db -o yaml",
    "kubectl config view --raw",
    "helm get values web",
    "openstack token issue",
    "aws secretsmanager get-secret-value --secret-id db",
    "aws ssm get-parameter --name x --with-decryption",
    "az keyvault secret show --name db --vault-name kv",
    "az account get-access-token",
    "gcloud secrets versions access latest --secret db",
    "gcloud auth print-access-token",
    "terraform output",
    "git config -l",
    "gh auth token",
    "ansible-vault view secrets.yml",
    "vault kv get secret/x",
    "curl -H 'Authorization: Bearer fixture-not-a-real-token' https://example.invalid",
    "mysql -pfixture-not-a-real-token -e 'show tables'",
    "cat .env",
    "cat < ~/.aws/credentials",
    "echo $GITHUB_TOKEN",
    "printenv",
    "env",
    "history",
  ])("%s can show credentials", (command) => {
    expect(classifyCommand(command).sensitive).toBe("secrets");
  });

  it.each([
    "kubectl logs web-1 --tail=50",
    "docker compose logs web",
    "psql -c 'select count(*) from users'",
    "pg_dump -h db.example.invalid app",
    "redis-cli GET key",
  ])("%s can show customer data", (command) => {
    expect(classifyCommand(command).sensitive).toBe("data");
  });

  it.each(["ls", "aws ssm get-parameter --name x", "git status"])("%s shows neither", (command) => {
    expect(classifyCommand(command).sensitive).toBeNull();
  });
});

describe("elevation", () => {
  it.each(["sudo ls", "doas ls", "sudo -i", "su -", "ssh ops@example.invalid sudo ls"])("%s runs elevated", (command) => {
    expect(classifyCommand(command).elevated).toBe(true);
  });
  it("plain commands are not elevated", () => {
    expect(classifyCommand("ls -la").elevated).toBe(false);
  });
});

describe("infrastructure targets", () => {
  it("a Kubernetes command without a context uses the terminal’s current one", () => {
    expect(targets("kubectl get pods")).toEqual([{ kind: "kubernetes-context", scope: null, value: null, source: "default", ambiguous: false, host: null }]);
    expect(targets("kubectl -n kube-system get pods")[0].source).toBe("default");
    expect(targets("kubectl get pods -n \"$NS\"")[0].source).toBe("default");
  });

  it("an explicit context is read from the command", () => {
    expect(targets("kubectl --context prod-eu get pods")).toEqual([{ kind: "kubernetes-context", scope: null, value: "prod-eu", source: "command", ambiguous: false, host: null }]);
    expect(targets("kubectl --context=prod-eu get pods")[0].value).toBe("prod-eu");
    expect(targets("helm --kube-context staging status web")[0].value).toBe("staging");
    expect(targets("kubectl config use-context prod-eu").map((target) => target.value)).toContain("prod-eu");
  });

  it("another kubeconfig makes the context ambiguous", () => {
    expect(targets("kubectl --kubeconfig=/tmp/other get pods")[0].ambiguous).toBe(true);
    expect(targets("KUBECONFIG=/tmp/other kubectl get pods")[0].ambiguous).toBe(true);
  });

  it("words chosen at run time leave the context unidentified", () => {
    expect(targets("kubectl get pods -n $NS")[0]).toMatchObject({ value: null, source: "command" });
    expect(targets("kubectl get pods --context=$CTX")[0]).toMatchObject({ value: null, source: "command" });
  });

  it("reads cloud profiles, projects and subscriptions", () => {
    expect(targets("aws --profile prod s3 ls")[0]).toMatchObject({ kind: "cloud-profile", scope: "aws", value: "prod", source: "command" });
    expect(targets("AWS_PROFILE=prod aws s3 ls")[0]).toMatchObject({ scope: "aws", value: "prod" });
    expect(targets("openstack --os-cloud prod server list")[0]).toMatchObject({ scope: "openstack", value: "prod" });
    expect(targets("az --subscription prod-sub vm list")[0]).toMatchObject({ scope: "azure", value: "prod-sub" });
    expect(targets("gcloud --project prod-project compute instances list")[0]).toMatchObject({ scope: "gcloud", value: "prod-project" });
    expect(targets("oci --profile PROD compute instance list")[0]).toMatchObject({ scope: "oci", value: "PROD" });
    expect(targets("aws s3 ls")[0]).toMatchObject({ scope: "aws", value: null, source: "default" });
  });

  it("reads Terraform workspaces, Docker contexts, SSH hosts and databases", () => {
    expect(targets("TF_WORKSPACE=prod terraform plan")[0]).toMatchObject({ kind: "terraform-workspace", value: "prod", source: "command" });
    expect(targets("terraform workspace select prod")[0]).toMatchObject({ kind: "terraform-workspace", value: "prod" });
    expect(targets("terraform plan")[0]).toMatchObject({ kind: "terraform-workspace", value: null, source: "default" });
    expect(targets("docker --context prod ps")[0]).toMatchObject({ kind: "other", scope: "docker-context", value: "prod" });
    expect(targets("docker -H ssh://ops@example.invalid ps")[0]).toMatchObject({ scope: "docker-context", value: null, source: "command" });
    expect(targets("ssh prod-db.example.invalid uptime")).toContainEqual(expect.objectContaining({ kind: "ssh-host", value: "prod-db.example.invalid" }));
    expect(targets("psql -h db.example.invalid -c 'select 1'")[0]).toMatchObject({ kind: "other", scope: "database", value: "db.example.invalid" });
    expect(targets("pulumi stack select prod")).toContainEqual(expect.objectContaining({ scope: "pulumi-stack", value: "prod" }));
  });

  it("a target nested in an SSH command belongs to that host", () => {
    const nested = targets("ssh ops@example.invalid kubectl get pods").find((target) => target.kind === "kubernetes-context");
    expect(nested?.host).toBe("ops@example.invalid");
  });

  it("local-only commands have no targets", () => {
    expect(targets("helm template ./chart")).toEqual([]);
    expect(targets("terraform fmt -check")).toEqual([]);
    expect(targets("podman ps")).toEqual([]);
    expect(targets("ls")).toEqual([]);
  });
});

describe("folders and paths", () => {
  it("cd and pushd move the folder; -C style options act in one", () => {
    expect(classifyCommand("cd /srv/app && rm -rf build").folders).toEqual([{ path: "/srv/app", moves: true }]);
    expect(classifyCommand("pushd /srv/x; popd").folders).toEqual([{ path: "/srv/x", moves: true }, { path: null, moves: true }]);
    expect(classifyCommand("git -C /srv/repo status").folders).toEqual([{ path: "/srv/repo", moves: false }]);
    expect(classifyCommand("env -C /srv/x ls").folders).toEqual([{ path: "/srv/x", moves: false }]);
    expect(classifyCommand("make -C /srv/x test").folders).toEqual([{ path: "/srv/x", moves: false }]);
    expect(classifyCommand("terraform -chdir=infra plan").folders).toEqual([{ path: "infra", moves: false }]);
    expect(classifyCommand("terragrunt run-all apply --terragrunt-working-dir=infra/prod").folders).toEqual([{ path: "infra/prod", moves: false }]);
  });

  it("home folders stay readable; a folder chosen at run time is unknown", () => {
    expect(classifyCommand("cd").folders).toEqual([{ path: "~", moves: true }]);
    expect(classifyCommand("cd ~/work/app").folders).toEqual([{ path: "~/work/app", moves: true }]);
    expect(classifyCommand("cd \"$DIR\"").folders).toEqual([{ path: null, moves: true }]);
    expect(classifyCommand("cd -").folders).toEqual([{ path: null, moves: true }]);
    expect(classifyCommand("cd ~other/app").folders).toEqual([{ path: null, moves: true }]);
  });

  it("folders on another host are not this machine’s", () => {
    expect(classifyCommand("ssh ops@example.invalid 'cd /srv && ls'").folders).toEqual([]);
  });

  it("collects path-like words from local commands", () => {
    expect(classifyCommand("cat < /srv/in > /srv/out").paths).toEqual(["/srv/in", "/srv/out"]);
    expect(classifyCommand("rm -rf prod/data").paths).toEqual(["prod/data"]);
    expect(classifyCommand("./deploy.sh --env=../prod/x").paths).toEqual(["../prod/x", "./deploy.sh"]);
    expect(classifyCommand("curl -o /srv/out https://example.invalid/x").paths).toEqual(["/srv/out"]);
    expect(classifyCommand("rm \"$FILE\"").paths).toEqual([]);
  });

  it("recognises paths and not URLs or remote copies", () => {
    expect(pathLike("/srv/app")).toBe("/srv/app");
    expect(pathLike("./x")).toBe("./x");
    expect(pathLike("~")).toBe("~");
    expect(pathLike("--file=conf/app.yaml")).toBe("conf/app.yaml");
    expect(pathLike("https://example.invalid/x")).toBeNull();
    expect(pathLike("s3://bucket/key")).toBeNull();
    expect(pathLike("ops@example.invalid:/srv/b")).toBeNull();
    expect(pathLike("--force")).toBeNull();
    expect(pathLike("build")).toBeNull();
  });
});

describe("workflow steps", () => {
  it("reads each step on its own and keeps the worst", () => {
    const steps = classifySteps(["ls", "rm -rf build"]);
    expect(steps.risk).toBe("destructive");
    expect(steps.invocations.map((item) => item.program)).toEqual(["ls", "rm"]);
  });

  it("the compiled workflow wrapper alone reads as unknown, which is why steps are classified", () => {
    const compiled = "sh -c 'status=0; for step do eval \"$step\"; status=$?; done; exit \"$status\"' husk-workflow 'ls' 'rm -rf build'";
    expect(classifyCommand(compiled).risk).toBe("unknown");
    expect(classifySteps(["ls", "git status"], compiled)).toMatchObject({ risk: "read-only", command: compiled });
  });

  it("a cd in one step carries into later steps", () => {
    expect(classifySteps(["cd /srv/app", "rm -rf build"]).folders).toEqual([{ path: "/srv/app", moves: true }]);
  });
});

it("treats shell history expansion as unknown, even inside a harmless command", () => {
  const result = classifyCommand("echo !!");
  expect(result.risk).toBe("unknown");
  expect(result.reasons.join(" ")).toContain("would recall an earlier command from the shell history");
});
