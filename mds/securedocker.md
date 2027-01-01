# Docker, Linux, Security. Kinda.

We will be exploring some Linux features in the context of a docker application container. Another way of explaining it would be to say we will talk about how to make more secure application containers.
We will not talk about hardening the host itself. A secure host means a more secure application container but that is discussion for another post. We will talk about the parts of apparmor and the firewall that are specific to containers though.<br/>
We will focus on Linux containers. FreeBSD has official OCI images now and podman runs them(see [here](https://docs.freebsd.org/en/books/handbook/containers/)) but that's podman and jails, not docker. Yes, windows containers exist.<br/>
We will not discuss performance. Here be performance penalties, but again that is not the focus of this post.<br/>

Before we begin, Linux docker containers are Linux. They are using most of the functionality that existed before application containers in the form of docker were a thing. Knowing Linux better means you know Linux Docker containers(application containers is a more correct term) better. We will see this point throughout this post.<br/>

## Base Image

We start with the first building block of a new docker image, The base image. By far the most used base images are the Alpine docker base image, followed by Debian and Ubuntu docker base images.
These distros have two major differences that we want to focus on:

- C standard library implementation
- the userspace utility implementation

Debian and Ubuntu(we are not forgetting that Ubuntu itself is a Debian derivative) both use glibc, as in gnu's [libc](https://www.gnu.org/software/libc/) implementation. Alpine uses [musl-libc](https://www.musl-libc.org/) as its C standard library implementation.<br/>
The major difference here which will come into play later on again is glibc has been around for much longer, so it has to keep backwards compatibility for a much longer period of time and for far more many things. Also the general attitude with the glibc team is that they have to support everything since if they don't then who will?<br/>
Libmusl on the other hand, does not try to support everything under the sun, a relatively newer project, comparatively, and, they keep their codebase lean.<br/>
As a result not all applications are supported by libmusl but a good number of them are.<br/>
In simpler terms, libmusl has a far smaller attack surface compared to glibc.<br/>

On to our second point, which is the cli utilities' implementation. Debian and Ubuntu use gnu's [Coreutils](https://www.gnu.org/software/coreutils/) while Alpine uses [Busybox](https://busybox.net/)(remember, we are talking about the most used application container bases. You can install a desktop version of Alpine with GNU coreutils).<br/>
Here we have the same situation as before, The GNU coreutils are bigger, do more and have a larger attack surface. Busybox is smaller, does not support as many features as GNU Coreutils but does support enough of them to make them useful. Needless to say, busybox is small and hence, it has a smaller attack surface.<br/>

To get a feel for how this plays out in the real world, you can look at some of the popular images that come in both Debian and Alpine flavours on dockerhub. Take a look at the number of reported vulnerabilities for both bases. The theme we observe is simple. The bigger the attack surface the bigger the number of vulnerabilities.<br/>

Alpine images are small, lean and functional, just like libmusl and busybox but there are still quite a few things on an alpine image that are extraneous. We can take them out and have a perfectly functioning application container.<br/>

That's how we get [distroless](https://github.com/GoogleContainerTools/distroless).<br/>
Distroless base images follow the same pattern as alpine base docker images, as in, less functionality while still keeping enough functionality to be able to do the job and minimize the attack surface.
Minimizing a base image like this means that the base images are very specialized so we have base images for golang, python, java and the like.<br/>

Finally, we have the scratch base image. The name is a literal one in the sense that it's actually an empty image. This, needless to say, is the safest base image. Just remember that empty means empty. No shell, no CA certificates, no nothing. If your application talks TLS to the outside world, you have to copy the CA bundle in yourself.<br/>

Whichever one you pick, pin it by digest(`image:tag@sha256:...`) and rebuild regularly. A tag is just a pointer and somebody else gets to move it.<br/>

## Docker Runtimes

By default docker uses containerd which in turn uses runc for the runtime. There are two additional runtimes that we want to focus on who try to provide a more secure runtime environment for docker.

- gvisor
- kata

### gvisor

gVisor creates a sandbox environment. Containers interact with the host through this sandboxed environment.<br/>
gvisor has two components. Gofer and Sentry. Sentry is a kernel that runs the containers and intercepts and responds to system calls made by the application so as not to have an application directly control the syscalls that it makes.<br/>
Gofer handles filesystem access(not /proc) for the application. Sentry and Gofer used to talk over 9P. That has since been replaced by LISAFS. On top of that, [directfs](https://gvisor.dev/blog/2023/06/27/directfs/) is on by default these days, which means Sentry gets to access the container's filesystem directly instead of asking Gofer for every little thing. It's faster but Sentry also gets to make more host syscalls. If you don't like that trade-off, `--directfs=false` gets you the old behaviour.<br/>
The application is a regular application. gVisor aims to provide an environment equivalent to Linux 4.4. gvisor presently does not implement every system call, `/proc` file or `/sys` file.<br/>
Every sandbox environment gets its own instance of Sentry. Every container in the sandbox gets its own instance of Gofer.<br/>
gVisor currently does not support all system calls. You can find the list of supported system calls for amd64 [here](https://gvisor.dev/docs/user_guide/compatibility/linux/amd64/).<br/>

```txt
  -------------
  |Application|
  -------------
       |system calls
       |
    --------  LISAFS -------
    |Sentry|<------->|Gofer|
    --------         -------
         | limited    |system
         | syscalls   |calls
        ---------------
        | Host Kernel |
        ---------------
               |
               |hardware
```

The flags are `runsc` options and not docker ones so they go into `/etc/docker/daemon.json`:

```json
{
  "runtimes": {
    "runsc": {
      "path": "/usr/local/bin/runsc"
    },
    "runsc-strict": {
      "path": "/usr/local/bin/runsc",
      "runtimeArgs": ["--directfs=false"]
    }
  }
}
```

After a docker restart you can choose either one per container using `runtime:` in the compose file.<br/>

A few things to keep in mind when using `runsc`:

- docker's embedded DNS server doesn't work on user-defined networks, which includes every compose network. No container names and no public names either. Use static addresses for the former and bind-mount a `resolv.conf` for the latter.
- it ignores the apparmor profile. It will not run with an SELinux label at all.
- keep the default `--network=sandbox`. `--network=host` is faster but it bypasses gvisor's own network stack.
- keep it updated. It's now your main security boundary.

### kata

Kata creates a sandbox environment for containers to interact with as proxy, not too dissimilar to gvisor but the main point of difference is that kata uses a VM to achieve this.<br/>
The catch is that on a VPS, kata needs nested virtualization and a lot of providers don't offer that. gvisor doesn't need it. My containers live on VPSes so gvisor it is for me.<br/>

gVisor and katacontainers allow us to implement defense in depth when it comes to application containers and host system security.<br/>

## Capabilities and Syscalls

Let's talk about capabilities for a bit.

From [man 7 capabilities](https://manpages.debian.org/bookworm/manpages/capabilities.7.en.html):

```txt
For the purpose of performing permission checks, traditional UNIX implementations distinguish two
categories of processes: privileged processes (whose effective user ID is 0, referred to as
superuser or root), and unprivileged processes (whose effective UID is nonzero).  Privileged
processes bypass all kernel permission checks, while unprivileged processes are subject to full
permission checking based on the process's credentials (usually: effective UID, effective GID, and
supplementary group list).

Starting with Linux 2.2, Linux divides the privileges traditionally associated with superuser into
distinct units, known as capabilities, which can be independently enabled and disabled.
Capabilities are a per-thread attribute.
```

Capabilities give you a more granular control over which privileges to give instead of just root and non-root.<br/>
Docker lets us choose which capabilities to give to a container. There is a gotcha here though. `cap_add` does not hand the capability to a non-root process. It only adds it to the set of capabilities that the container is allowed to have. The process itself still ends up with nothing unless the executable has the matching file capability(we'll get to that in a bit).<br/>
"But my non-root container with `cap_drop: ALL` binds to port 80 just fine". Yes, it does, and it has nothing to do with capabilities. Docker sets `net.ipv4.ip_unprivileged_port_start` to `0` inside the container's network namespace so there are no privileged ports in there to begin with.<br/>
As an example, a simple application making calls to API endpoints and writing results back to a database does not require any capabilities. It can run under a non-privileged user with no capabilities and do all the tasks that it needs to do.
That being said, determining which capabilities are required can be a bit challenging when it comes to certain applications since there is no straightforward way of achieving this. In certain cases we can get away with dropping all capabilities, running our application and then trying to figure out, based on the received error messages, which capability is missing and needs to be given to the application. But in certain cases this may not be feasible or practical.

A less painful way is to ask the kernel. [bpftrace](https://github.com/bpftrace/bpftrace) lets us trace the kernel function that does the capability checks and see what our container is actually asking for:

```sh
CID=$(docker inspect -f '{{.Id}}' mycontainer)
sudo bpftrace -e "
kprobe:cap_capable
/cgroup == cgroupid(\"/sys/fs/cgroup/system.slice/docker-${CID}.scope\")/
{ @[comm, arg2] = count(); }"
```

The number is the capability, so `10` is `CAP_NET_BIND_SERVICE`. You can look up the rest in `linux/capability.h`. Take the output with a grain of salt though. The kernel checks for capabilities in places where a "no" is perfectly fine, so a check does not mean your application needs it. Use it as a shortlist and not as the final answer.<br/>
Do this with `runc`. With `runsc` the application's syscalls never reach the host kernel directly, so what you end up tracing is Sentry and not your application.<br/>

From [man 2 syscalls](https://manpages.debian.org/bookworm/manpages-dev/syscalls.2.en.html):

```txt
The system call is the fundamental interface between an application and the Linux kernel.
```

The Linux kernel lets us choose which ones of these interface calls can be allowed to be made by an application. We can essentially filter which syscalls are allowed and which ones are not on a per application basis. Docker enables this functionality with an arguably more friendly approach.<br/>
Capabilities and syscall filtering are tools to implement principle of least privilege. Ideally, we would like to allow a container to only have access to what it needs and just that. Not more, and obviously not less.<br/>

### capabilities in the wild

Capabilities are a Linux feature, docker allows us to use that with application containers. We'll look at a very simple example of how one can set capabilities for a regular executable on Linux.<br/>
[man 8 setcap](https://manpages.debian.org/bookworm/libcap2-bin/setcap.8.en.html) lets us set capabilities for a file.

Let's take netcat and ask it to listen on port 80 as a normal user:

```sh
$ cp "$(command -v nc)" ./nc-cap
$ ./nc-cap -l 80
nc-cap: Permission denied
$ sudo setcap cap_net_bind_service=+ep ./nc-cap
$ getcap ./nc-cap
./nc-cap cap_net_bind_service=ep
$ ./nc-cap -l 80
```

The second time around it just sits there and listens. We did not need root, we only needed the one thing that root was being used for.<br/>
This one can also bite you in a container. If an image ships an executable with a file capability like the one above and you drop that capability, the kernel will refuse to execute it altogether and all you get is a very helpful `operation not permitted`. So if an image dies on you after a `cap_drop: ALL`, run `getcap` on its entrypoint before you start pulling your hair out.<br/>

### syscall Filtering in the wild

As an example we will look at [man 1 bwrap](https://manpages.debian.org/bookworm/bubblewrap/bwrap.1.en.html).
[Bubblewrap](https://github.com/containers/bubblewrap) allows us to sandbox an application, not too dissimilar to docker. Flatpaks use bubblewrap as part of their sandbox.<br/>
Bubblewrap can optionally take in a list of syscalls to [filter](https://www.kernel.org/doc/html/v4.19/userspace-api/seccomp_filter.html).<br/>
The filter is expressed as a BPF(Berkeley Packet Filter program - remember when I said docker gives you a [friendlier](https://docs.docker.com/engine/security/seccomp/) interface to seccomp?) program.<br/>
Below is a short program that defines a BPF program that can be passed to an application using bwrap that lets us log all the syscalls the application makes to syslog.<br/>

```c
#include <fcntl.h>
#include <seccomp.h>
#include <stdbool.h>
#include <unistd.h>

void log_all_syscalls(void) {
  scmp_filter_ctx ctx = seccomp_init(SCMP_ACT_LOG);
  seccomp_arch_add(ctx, SCMP_ARCH_X86_64);
  seccomp_export_bpf(ctx, 1);
  seccomp_export_pfc(ctx, 2);
  seccomp_release(ctx);
}

int main(int argc, char **argv) {
  log_all_syscalls();
}
```

Building is straightforward. Just remember to link against `libseccomp` with `-lseccomp`.<br/>

```bash
gcc main.c -lseccomp
```

Running the above code we get this:<br/>

```txt
 > 5@#
# pseudo filter code start
#
# filter for arch x86_64 (3221225534)
if ($arch == 3221225534)
  # default action
  action LOG;
# invalid architecture action
action KILL;
#
# pseudo filter code end
#
```

```bash
#!/usr/bin/dash

TEMP_LOG=/tmp/seccomp_logging_filter.bpf

./a.out > ${TEMP_LOG}

bwrap --seccomp 9 9<${TEMP_LOG} bash
```

Then we can go and see where the logs end up. On my host, they are logged under `/var/log/audit/audit.log` and they look like this:

```txt
type=SECCOMP msg=audit(1716144132.339:4036728): auid=1000 uid=1000 gid=1000 ses=1 subj=unconfined pid=19633 comm="bash" exe="/usr/bin/bash" sig=0 arch=c000003e syscall=13 compat=0 ip=0x7fa58591298f code=0x7ffc0000AUID="devi" UID="devi" GID="devi" ARCH=x86_64 SYSCALL=rt_sigaction
type=SECCOMP msg=audit(1716144132.339:4036729): auid=1000 uid=1000 gid=1000 ses=1 subj=unconfined pid=19633 comm="bash" exe="/usr/bin/bash" sig=0 arch=c000003e syscall=13 compat=0 ip=0x7fa58591298f code=0x7ffc0000AUID="devi" UID="devi" GID="devi" ARCH=x86_64 SYSCALL=rt_sigaction
type=SECCOMP msg=audit(1716144132.339:4036730): auid=1000 uid=1000 gid=1000 ses=1 subj=unconfined pid=19633 comm="bash" exe="/usr/bin/bash" sig=0 arch=c000003e syscall=13 compat=0 ip=0x7fa58591298f code=0x7ffc0000AUID="devi" UID="devi" GID="devi" ARCH=x86_64 SYSCALL=rt_sigaction
type=SECCOMP msg=audit(1716144132.339:4036731): auid=1000 uid=1000 gid=1000 ses=1 subj=unconfined pid=19633 comm="bash" exe="/usr/bin/bash" sig=0 arch=c000003e syscall=13 compat=0 ip=0x7fa58591298f code=0x7ffc0000AUID="devi" UID="devi" GID="devi" ARCH=x86_64 SYSCALL=rt_sigaction
type=SECCOMP msg=audit(1716144132.339:4036732): auid=1000 uid=1000 gid=1000 ses=1 subj=unconfined pid=19633 comm="bash" exe="/usr/bin/bash" sig=0 arch=c000003e syscall=13 compat=0 ip=0x7fa58591298f code=0x7ffc0000AUID="devi" UID="devi" GID="devi" ARCH=x86_64 SYSCALL=rt_sigaction
type=SECCOMP msg=audit(1716144132.339:4036733): auid=1000 uid=1000 gid=1000 ses=1 subj=unconfined pid=19633 comm="bash" exe="/usr/bin/bash" sig=0 arch=c000003e syscall=14 compat=0 ip=0x7fa5859664f4 code=0x7ffc0000AUID="devi" UID="devi" GID="devi" ARCH=x86_64 SYSCALL=rt_sigprocmask
type=SECCOMP msg=audit(1716144132.339:4036734): auid=1000 uid=1000 gid=1000 ses=1 subj=unconfined pid=19633 comm="bash" exe="/usr/bin/bash" sig=0 arch=c000003e syscall=13 compat=0 ip=0x7fa58591298f code=0x7ffc0000AUID="devi" UID="devi" GID="devi" ARCH=x86_64 SYSCALL=rt_sigaction
type=SECCOMP msg=audit(1716144132.339:4036735): auid=1000 uid=1000 gid=1000 ses=1 subj=unconfined pid=19633 comm="bash" exe="/usr/bin/bash" sig=0 arch=c000003e syscall=1 compat=0 ip=0x7fa5859ce5d0 code=0x7ffc0000AUID="devi" UID="devi" GID="devi" ARCH=x86_64 SYSCALL=write
type=SECCOMP msg=audit(1716144132.339:4036736): auid=1000 uid=1000 gid=1000 ses=1 subj=unconfined pid=19633 comm="bash" exe="/usr/bin/bash" sig=0 arch=c000003e syscall=1 compat=0 ip=0x7fa5859ce5d0 code=0x7ffc0000AUID="devi" UID="devi" GID="devi" ARCH=x86_64 SYSCALL=write
type=SECCOMP msg=audit(1716144132.339:4036737): auid=1000 uid=1000 gid=1000 ses=1 subj=unconfined pid=19633 comm="bash" exe="/usr/bin/bash" sig=0 arch=c000003e syscall=270 compat=0 ip=0x7fa5859d77bc code=0x7ffc0000AUID="devi" UID="devi" GID="devi" ARCH=x86_64 SYSCALL=pselect6
```

Docker allows us to do the [same](https://docs.docker.com/engine/security/seccomp/). We can give docker a seccomp profile to filter out the syscalls that are not required for a specific container.<br/>
You can find the default docker seccomp profile [here](https://github.com/moby/profiles/blob/main/seccomp/default.json).<br/>
If you are using gvisor, check your version. Starting with `release-20261123.1`, `runsc` applies the container's seccomp profile inside the sandbox by default. Before that, it ignored the profile unless you passed it `--oci-seccomp`.<br/>

bpftrace can do the same for syscalls with `tracepoint:raw_syscalls:sys_enter`, which is a good starting point for a custom profile.<br/>

### Apparmor

Apparmor is usually thought of as a host thing but docker uses it per container. On a host with apparmor enabled, every container gets the [docker-default](https://docs.docker.com/engine/security/apparmor/) profile unless you tell it otherwise. You can write a stricter one and give it to a specific container:<br/>

```yaml
    security_opt:
      - apparmor=my-stricter-profile
```

Two cases where you don't get any of this: `runsc`, which ignores the profile, and rootless docker, which does not support apparmor.<br/>

### The Cheap Ones

These cost you next to nothing and should be on every container unless there is a reason for them not to be:

- `no-new-privileges`: a process can't gain more privileges than its parent through a setuid executable. So a forgotten `su` or `sudo` in the image is of no use to anyone.
- `read_only: true`: the root filesystem is read-only. An attacker can't drop anything in there and it also tells you exactly where your application writes to, because it will complain. Give it a `tmpfs` with `noexec,nosuid,nodev` and a size for those paths.
- `user`: run as non-root. Note that this only sets the UID and GID. It does not map anything to a user on the host. If you want that, look at user namespaces or rootless docker.
- a limit on memory, CPU and PIDs. None of the above will stop a fork bomb. With gvisor, be generous with the PID limit since what gets counted are the sandbox's own host threads.

One gotcha with `read_only` and `tmpfs`. A tmpfs starts out empty. If you mount one over a directory that the image ships files in, you are hiding those files. Some images write to their own config directory on startup and for those `read_only` is more work than it looks. Ask me how I know.<br/>

## Namespaces

```txt
A namespace wraps a global system resource in an abstraction that makes it appear to the processes
within the namespace that they have their own isolated instance of the global resource.  Changes
to the global resource are visible to other processes that are members of the namespace, but are
invisible to other processes.  One use of namespaces is to implement containers.
```

From [man 7 namespaces](https://manpages.debian.org/bookworm/manpages/namespaces.7.en.html).
You can think of namespaces as almost the same thing as a namespace does in some programming languages.<br/>
Docker uses its own namespaces for the containers so as to further isolate the application containers from the host system.<br/>

### Namespaces in the Wild

As an example let's look at the script provided below. Here we are creating a new network namespace. The new interface is provided by simply connecting an android phone for USB tethering. Depending on the situation you have going on and the `udev` naming rules the interface name will differ but the concept is the same. We are creating a new network namespace for a second internet provider, which in this case, is our android phone. We then use this network namespace to execute commands in the context of this specific network namespace. Essentially, we can choose which applications get to use our phone internet and which ones use whatever it is we were previously connected to.<br/>

```sh
#!/usr/bin/env sh
PHONE_NS=phone_ns
IF=enp0s20f0u6

sudo ip netns add ${PHONE_NS}
sudo ip link set ${IF} netns ${PHONE_NS}
sudo ip netns exec ${PHONE_NS} ip link set ${IF} up
sudo ip netns exec ${PHONE_NS} ip link set dev lo up
sudo ip netns exec ${PHONE_NS} dhclient ${IF}
```

```sh
$ sudo ip netns exec phone_ns curl -4 icanhazip.com
113.158.237.102
$ curl -4 icanhazip.com
114.201.132.98
```

**_HINT_**: The IP addresses are made up. The only thing that matters is that they are different.<br/>

Since we have the android phone's interface on another namespace the two cannot interfere with each other. This is pretty much how docker uses namespaces.<br/>
Without a network namespace we would have to make a small VM, run a VPN on the VM and then make a socks5 proxy to the VM from the host and then have applications pass their traffic through a socks5 proxy with varying degrees of success.<br/>
**_NOTE_**: since we are not running the script on a hook, you might blow out your net having two upstreams at the same time. In which case, run the script, then restart NetworkManager or whatever you have.

## Outbound Traffic

We spend all this time deciding what gets to talk to our containers and then let the containers talk to whoever they want. Think about it. When was the last time your web server had a legitimate reason to open a connection to some random address on the internet? For an attacker though, that is how the second stage gets downloaded and how your data leaves.<br/>

If a container does not need to talk to the outside world at all, the answer is simple. Put it on a network with `internal: true`. It can't leak because it can't, not because we think we configured it correctly.<br/>
If it does not need any network, then `network_mode: none`.<br/>

Now for the annoying case: a container that has published ports. Docker will not publish ports for an internal network. Compose will happily accept the config but the port won't be there. What we want is "let clients in, let nothing out" and docker has no option for that. We need the firewall.<br/>

I use ufw so that's what we'll go with. The obvious thing to try is `ufw route deny`. It doesn't work. Docker puts its own rules ahead of ufw's so by the time ufw gets a say, the packet is long gone. What docker does give us is the `DOCKER-USER` chain, which is checked before docker's own rules, and ufw can load rules into that.<br/>

First we give the bridge a fixed name so that we have something to match on:

```yaml
networks:
  frontend:
    driver: bridge
    driver_opts:
      com.docker.network.bridge.name: br-frontend
```

Then we add this to the end of both `/etc/ufw/after.rules` and `/etc/ufw/after6.rules`:

```txt
*filter
:DOCKER-USER - [0:0]
-A DOCKER-USER -i br-frontend ! -o br-frontend -m conntrack --ctstate NEW -j DROP
COMMIT
```

We are only dropping new connections that come from the bridge and go somewhere else. Replies to the clients that connected to us are not new connections so they go through.<br/>
That takes care of the internet. The host itself is a different matter since that traffic does not go through `DOCKER-USER`:

```sh
sudo ufw prepend deny in on br-frontend
sudo ufw reload
```

We use `prepend` so that it ends up above the rules you already have. Otherwise your "allow ssh from anywhere" also means allow ssh from the container.<br/>

And don't take my word for it. Test it:

```sh
docker run --rm --network myproject_frontend alpine wget -T 5 -qO- http://1.1.1.1
```

This should time out while your published ports keep working.<br/>

Some notes:

- `ufw reload` flushes `DOCKER-USER`. If you have something else putting rules in there, like fail2ban or crowdsec, they will be gone until it adds them again.
- with rootless docker, the bridge lives in another network namespace so the host's ufw can't see it.
- `DOCKER-USER` only exists with docker's iptables backend, which is the default.

## Secrets

Compose lets you define `secrets`. The name is a bit generous. With docker swarm, secrets are actually encrypted at rest. With compose, a file-based secret is a bind mount. That's it. You have a plain-text file on the host and it gets mounted at `/run/secrets/<name>` inside the container.<br/>
It is still better than environment variables. Those end up in `docker inspect`, get inherited by every child process and docker also writes them to `/var/lib/docker/containers/<id>/config.v2.json` on your disk. `env_file` does not save you from any of that.<br/>

### Images That Only Know Environment Variables

Some images, postgres being one, support `_FILE` variables. That is a convention implemented by the entrypoint script of the image and not a docker feature, so a lot of images don't have it. You don't need a custom image for those, you can wrap the entrypoint in the compose file:<br/>

```yaml
x-secret-env: &secret-env
  - /bin/sh
  - -ec
  - |
    for f in /run/secrets/*; do
      v="$$(cat "$$f")"
      export "$${f##*/}=$$v"
    done
    exec "$$@"
  - secret-env

services:
  app:
    image: some/image
    entrypoint: *secret-env
    command: ["/original/entrypoint", "args"]
    secrets:
      - source: api_key
        target: API_KEY
```

Every secret becomes an environment variable named after its `target`. The `$$` is how you escape a `$` in compose. Overriding the entrypoint drops the image's `CMD` as well so you have to put both the original entrypoint and its arguments in `command`.<br/>
It's still an environment variable so child processes inherit it, but at least docker does not know about it and it does not end up on the disk. This needs a shell so no dice for distroless and scratch images.<br/>

## SBOM and Provenance Attestation

What is SBOM?
NIST defines SBOM as a “formal record containing the details and supply chain relationships of various components used in building software.".<br/>
It contains details about the components used to create a certain piece of software.<br/>
SBOM is meant to help mitigate the threat of supply chain attacks(remember xz?).<br/>

What is provenance?

```txt
The provenance attestations include facts about the build process, including details such as:

    Build timestamps
    Build parameters and environment
    Version control metadata
    Source code details
    Materials (files, scripts) consumed during the build
```

[source](https://docs.docker.com/build/metadata/attestations/slsa-provenance/)

## Example

Let's review all that we learned about in the form of a light exercise.<br/>

For the first build, we use a non-vendored version.
Vendoring means that you store your dependencies locally. This means you are in control of your dependencies. You don't need to pull them from a remote. Even if one or more of your dependencies disappear or get compromised upstream, your build still uses the copy that you have. One of the more famous examples is Lua. The Lua foundation actually recommend vendoring your Lua dependency.<br/>
Vendoring helps with build reproducibility.<br/>

We will use [milla](https://github.com/terminaldweller/milla) as an example. It's a simple go codebase.

```Dockerfile
FROM golang:1.27-alpine3.25 AS builder
WORKDIR /milla
COPY go.sum go.mod /milla/
RUN go mod download
COPY *.go /milla/
RUN go build

FROM alpine:3.25
ENV HOME=/home/user
RUN set -eux; \
  adduser -u 1001 -D -h "$HOME" user; \
  mkdir "$HOME/.irssi"; \
  chown -R user:user "$HOME"
COPY --from=builder /milla/milla "$HOME/milla"
RUN chown user:user "$HOME/milla"
USER user
ENTRYPOINT ["/home/user/milla"]
```

The first docker image build is fairly simple. We copy the source code in, get our dependencies and build a static executable. As for the second stage of the build, we make a non-privileged user, put the executable into a new base image and switch to that user. Don't forget the `USER` line. Without it, you have gone through the trouble of making a user and then you are running as root anyway.<br/>

The second build is a vendored build with a distroless base. We run `go mod vendor` once and commit the `vendor` directory. Then we copy over the source code for the project and all its dependencies and build. Nothing gets downloaded during the build. `-mod=vendor` makes that explicit.

```Dockerfile
FROM golang:1.27-alpine3.25 AS builder
WORKDIR /milla
COPY go.sum go.mod /milla/
COPY vendor /milla/vendor
COPY *.go /milla/
RUN CGO_ENABLED=0 go build -mod=vendor

FROM gcr.io/distroless/static-debian13:nonroot
COPY --from=builder /milla/milla "/usr/bin/milla"
ENTRYPOINT ["milla"]
```

The `nonroot` tag means the image runs as a non-root user by default.<br/>

Below you can see an example docker compose file. Milla can optionally use a postgres database to store messages. We also include a pgadmin instance. Now let's talk about the docker compose file.<br/>

```yaml
services:
  terra:
    image: milla_distroless_vendored
    build:
      context: .
      dockerfile: ./Dockerfile_distroless_vendored
    deploy:
      resources:
        limits:
          memory: 128M
          cpus: "1.0"
          pids: 512
    logging:
      driver: "json-file"
      options:
        max-size: "100m"
        max-file: "3"
    networks:
      terranet:
      pgnet:
    user: 1000:1000
    restart: unless-stopped
    entrypoint: ["/usr/bin/milla"]
    command: ["--config", "/config.toml"]
    volumes:
      - ./config.toml:/config.toml:ro
      - ./resolv.conf:/etc/resolv.conf:ro
      - /etc/localtime:/etc/localtime:ro
    read_only: true
    security_opt:
      - no-new-privileges
    cap_drop:
      - ALL
    runtime: runsc
  postgres:
    image: postgres:16-alpine3.25
    deploy:
      resources:
        limits:
          memory: 4096M
          cpus: "2.0"
          pids: 1024
    logging:
      driver: "json-file"
      options:
        max-size: "200m"
        max-file: "3"
    user: "70:70"
    restart: unless-stopped
    ports:
      - "127.0.0.1:5455:5432/tcp"
    volumes:
      - terra_postgres_vault:/var/lib/postgresql/data
      - ./scripts/:/docker-entrypoint-initdb.d/:ro
    tmpfs:
      - /run/postgresql:rw,noexec,nosuid,nodev,size=16m,uid=70,gid=70,mode=0775
      - /tmp:rw,noexec,nosuid,nodev,size=64m
    environment:
      - POSTGRES_PASSWORD_FILE=/run/secrets/pg_pass_secret
      - POSTGRES_USER_FILE=/run/secrets/pg_user_secret
      - POSTGRES_INITDB_ARGS_FILE=/run/secrets/pg_initdb_args_secret
      - POSTGRES_DB_FILE=/run/secrets/pg_db_secret
    networks:
      pgnet:
        ipv4_address: 172.31.77.10
      dbnet:
    secrets:
      - pg_pass_secret
      - pg_user_secret
      - pg_initdb_args_secret
      - pg_db_secret
    read_only: true
    security_opt:
      - no-new-privileges
    cap_drop:
      - ALL
    runtime: runsc
  pgadmin:
    image: dpage/pgadmin4:9.20
    deploy:
      resources:
        limits:
          memory: 1024M
          cpus: "1.0"
          pids: 256
    logging:
      driver: "json-file"
      options:
        max-size: "100m"
        max-file: "3"
    environment:
      - PGADMIN_LISTEN_PORT=${PGADMIN_LISTEN_PORT:-5050}
      - PGADMIN_DEFAULT_EMAIL=${PGADMIN_DEFAULT_EMAIL:-devi@terminaldweller.com}
      - PGADMIN_DEFAULT_PASSWORD_FILE=/run/secrets/pgadmin_pass
      - PGADMIN_DISABLE_POSTFIX=${PGADMIN_DISABLE_POSTFIX:-YES}
    ports:
      - "127.0.0.1:5050:5050/tcp"
    restart: unless-stopped
    volumes:
      - terra_pgadmin_vault:/var/lib/pgadmin
    networks:
      - dbnet
    secrets:
      - pgadmin_pass
    security_opt:
      - no-new-privileges
    cap_drop:
      - ALL
networks:
  terranet:
    driver: bridge
  pgnet:
    driver: bridge
    internal: true
    ipam:
      config:
        - subnet: 172.31.77.0/24
  dbnet:
    driver: bridge
    driver_opts:
      com.docker.network.bridge.name: br-dbnet
volumes:
  terra_postgres_vault:
  terra_pgadmin_vault:
secrets:
  pg_pass_secret:
    file: /run/milla-secrets/pg_pass
  pg_user_secret:
    file: /run/milla-secrets/pg_user
  pg_initdb_args_secret:
    file: /run/milla-secrets/pg_initdb_args
  pg_db_secret:
    file: /run/milla-secrets/pg_db
  pgadmin_pass:
    file: /run/milla-secrets/pgadmin_pass
```

We are assigning memory, CPU and PID limits for the containers. We are also limiting the size of the logs we are keeping on disk.<br/>
Now for the networking side of compose. We have three networks:

- `terranet` is milla's way out. Milla needs to talk to IRC servers and APIs so this one is a normal bridge.
- `pgnet` is where milla talks to postgres. It is marked internal. Milla runs on `runsc` so it can't resolve `postgres`. We give postgres a static address and use that in milla's config. That's also why we are bind-mounting a `resolv.conf` for milla.
- `dbnet` is where pgadmin talks to postgres. Both have published ports so it can't be internal. This is the one that gets the ufw treatment from before, with `br-dbnet` as the bridge name.

This makes it so that milla and pgadmin do not have access to each other. This is in line with the principle of least privilege. Milla and pgadmin don't need to talk to each other so they can't do that. And out of the three, milla is the only one that gets to talk to the internet.<br/>
Also we refrain from using host networking.<br/>
We are also binding the open ports to the host's localhost interface. This does not let us connect to the endpoints directly. In our example we don't need the ports to be exposed to the internet but we will need access to them. What we can do is bind the open ports to the host's localhost and then use ssh to forward the ports onto our own machine, assuming the docker host is a remote.<br/>

```sh
ssh -L 127.0.0.1:5460:127.0.0.1:5455 user@remotehost
```

We run milla as `1000:1000`. Like we said before, this just sets the UID and GID so make sure that `config.toml` is readable by them. Postgres runs as `70:70`, which is the postgres user in the alpine image, so that it does not need to start as root and then drop its privileges. That is also what lets us drop all of its capabilities. Milla makes requests and only ever needs high-numbered ports so it doesn't need any either.<br/>
We run both postgres and milla with gvisor's runsc runtime since it's possible to do so. Pgadmin stays on runc so it gets docker's default seccomp and apparmor profiles. It also doesn't get `read_only` since its entrypoint writes its config into the image's own directory on startup.<br/>
If you don't want the file on the disk either, put it somewhere under `/run` on the host, which is a `tmpfs`. Just remember that it's gone after a reboot.<br/>

Now onto the attestations.<br/>
In order to view the SBOM for the image we will use docker [scout](https://docs.docker.com/scout/install/).<br/>

```sh
docker scout sbom milla
docker scout sbom milla_distroless_vendored
```

The SBOMs can be viewed [here](https://gist.github.com/terminaldweller/8e8ecdcb68d4052aecb6804823648b4d) and [here](https://gist.github.com/terminaldweller/f4ede7122f159506f8e6e6be2bfd6a8b) respectively. Note that these are from an older build of the two images so the versions will not match the Dockerfiles above.<br/>

Now let's look at the provenance attestations.

```sh
docker buildx imagetools inspect terminaldweller/milla:main --format "{{ json .Provenance.SLSA }}"
```

And [here](https://gist.github.com/terminaldweller/033ae07a9e685db85b18eb822dea4be3) you can look at the result.<br/>

## Further Reading

- [man 7 cgroups](https://manpages.debian.org/bookworm/manpages/cgroups.7.en.html)
- system containers using [lxc/incus](https://github.com/lxc/incus)
- [katacontainers](https://katacontainers.io/)
- gvisor's [security model](https://gvisor.dev/docs/architecture_guide/security/)
- docker's docs on [packet filtering and firewalls](https://docs.docker.com/engine/network/packet-filtering-firewalls/)
- [bpftrace](https://github.com/bpftrace/bpftrace)

<p>
  <div class="timestamp">timestamp:1798784232</div>
  <div class="version">version:1.2.0</div>
  <div class="rsslink">https://blog.terminaldweller.com/rss/feed</div>
  <div class="originalurl">https://raw.githubusercontent.com/terminaldweller/blog/main/mds/securedocker.md</div>
</p>
