"use strict";

const fs = require("fs");
const path = require("path");

var blogs = [
  {
    title: "Turning C structs into Lua tables",
    slug: "c_struct_lua_table",
    body: fs.readFileSync(path.join(__dirname) + "/mds/cstruct2luatable.md"),
    teaser: fs.readFileSync(path.join(__dirname) + "/mds/cstruct2luatable.txt"),
    keywords: ["c", "lua"],
  },
  {
    title: "Lazy Makefiles",
    slug: "lazy_makefile",
    body: fs.readFileSync(path.join(__dirname) + "/mds/lazymakefiles.md"),
    teaser: fs.readFileSync(path.join(__dirname) + "/mds/lazymakefiles.txt"),
    keywords: ["makefile", "c", "c++"],
  },
  {
    title: "One Chat Client For Everything",
    slug: "one_chat_client_for_everything",
    body: fs.readFileSync(
      path.join(__dirname) + "/mds/oneclientforeverything.md",
    ),
    teaser: fs.readFileSync(
      path.join(__dirname) + "/mds/oneclientforeverything.txt",
    ),
    keywords: [
      "irc",
      "matrix",
      "mattermost",
      "matterbridge",
      "bitlbee",
      "irssi",
    ],
  },
  {
    title: "How to Get your SMS on IRC",
    slug: "how_to_get_your_sms_on_irc",
    body: fs.readFileSync(
      path.join(__dirname) + "/mds/howtogetyourSMSonIRC.md",
    ),
    teaser: fs.readFileSync(
      path.join(__dirname) + "/mds/howtogetyourSMSonIRC.txt",
    ),
    keywords: ["irc", "bot", "sms"],
  },
  {
    title:
      "What to do with your DNS when ODoH's Trust-Me-Bruh Model doesn't work for you",
    slug: "what_to_do_with_your_dns",
    body: fs.readFileSync(path.join(__dirname) + "/mds/DNS.md"),
    teaser: fs.readFileSync(path.join(__dirname) + "/mds/DNS.txt"),
    keywords: ["dns", "dot", "dot", "odoh", "tor", "dnscrypt-proxy", "vagrant"],
  },
  {
    title: "After NTP comes NTS",
    slug: "after_ntp_comes_nts",
    body: fs.readFileSync(path.join(__dirname) + "/mds/NTP.md"),
    teaser: fs.readFileSync(path.join(__dirname) + "/mds/NTP.txt"),
    keywords: ["ntp", "nts", "socks5"],
  },
  {
    title: "Docker, Linux, Security. Kinda.",
    slug: "docker_linux_security",
    body: fs.readFileSync(path.join(__dirname) + "/mds/securedocker.md"),
    teaser: fs.readFileSync(path.join(__dirname) + "/mds/securedocker.txt"),
    keywords: ["docker", "linux", "security"],
  },
  {
    title: "A Disposable Firefox Instance",
    slug: "disposable_firefox_instance",
    body: fs.readFileSync(path.join(__dirname) + "/mds/disposablefirefox.md"),
    teaser: fs.readFileSync(
      path.join(__dirname) + "/mds/disposablefirefox.txt",
    ),
    keywords: ["vagrant", "linux", "libvirt", "firefox", "qemu", "ufw"],
  },
  {
    title: "Make your zsh prompt go faster",
    slug: "zsh_go_fast",
    body: fs.readFileSync(path.join(__dirname) + "/mds/zshgofast.md"),
    teaser: fs.readFileSync(path.join(__dirname) + "/mds/zshgofast.txt"),
    keywords: ["zsh"],
    lastUpdatedAt: Date.parse("2024-12-29"), // no timestamp in the post
  },
  {
    title: "A recursive DNS server",
    slug: "a_recursive_dns_server",
    body: fs.readFileSync(path.join(__dirname) + "/mds/arecursivednsserver.md"),
    teaser: fs.readFileSync(
      path.join(__dirname) + "/mds/arecursivednsserver.txt",
    ),
    keywords: ["dns", "dnsdist"],
  },
  {
    title: "An authoritative DNS server",
    slug: "a_authoritative_dns_server",
    body: fs.readFileSync(
      path.join(__dirname) + "/mds/anauthoritativednsserver.md",
    ),
    teaser: fs.readFileSync(
      path.join(__dirname) + "/mds/anauthoritativednsserver.txt",
    ),
    keywords: ["dns", "yggdrasil", "dnsdist", "knot"],
  },
  {
    title: "Yggdrasil All the Things",
    slug: "yggdrasil_all_the_things",
    body: fs.readFileSync(
      path.join(__dirname) + "/mds/yggdrasilallthethings.md",
    ),
    teaser: fs.readFileSync(
      path.join(__dirname) + "/mds/yggdrasilallthethings.txt",
    ),
    keywords: ["yggdrasil", "vxlan", "openwrt", "linux", "freebsd"],
  },
  {
    title: "WiFi Security",
    slug: "wifisecurity",
    body: fs.readFileSync(path.join(__dirname) + "/mds/wifisecurity.md"),
    teaser: fs.readFileSync(path.join(__dirname) + "/mds/wifisecurity.txt"),
    keywords: ["wifi", "airsnitch", "nftables", "openwrt"],
  },
];

// use the timestamp in the footer of the post. with the current time, every post
// looks new to rss readers whenever the db is reloaded
blogs.forEach((blog) => {
  blog.body = blog.body.toString();
  blog.teaser = blog.teaser.toString();
  const stamps = [...blog.body.matchAll(/timestamp:(\d+)/g)];
  if (stamps.length) {
    blog.lastUpdatedAt = Number(stamps.pop()[1]) * 1000;
  } else if (!blog.lastUpdatedAt) {
    throw new Error(blog.slug + " has no timestamp");
  }
});

// update the posts that are already there and add the new ones
const result = db.blogposts.bulkWrite(
  blogs.map((blog) => ({
    replaceOne: {
      filter: { slug: blog.slug },
      replacement: blog,
      upsert: true,
    },
  })),
);
console.log(
  `${result.upsertedCount} added, ${result.modifiedCount} updated, ` +
    `${blogs.length - result.upsertedCount - result.modifiedCount} unchanged`,
);
