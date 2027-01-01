#!/usr/bin/env node
"use strict";

const express = require("express");
const sitemap = require("express-sitemap-xml");
const path = require("path");
const mit = require("markdown-it")({ html: true })
  .enable(["table"])
  .disable(["strikethrough"])
  .use(require("markdown-it-texmath"), {
    engine: require("katex"),
    delimiters: "gitlab",
    katexOptions: { macros: { "\\RR": "\\mathbb{R}" } },
  })
  .use(require("markdown-it-multimd-table"))
  .use(require("markdown-it-highlightjs"), {
    inline: true,
    auto: false,
    code: true,
  });
const helmet = require("helmet");
const morgan = require("morgan");
const model = require("./model");

model.dbInit();

const app = express();
app.disable("x-powered-by");
app.use(express.static(path.join(__dirname, "css")));
app.use(express.static(path.join(__dirname, "static")));
app.use("/katex", express.static(path.dirname(require.resolve("katex"))));
app.set("views", path.join(__dirname, "views"));
app.set("view engine", "ejs");
app.set("view engine", "pug");

app.use(helmet());

app.use((req, res, next) => {
  res.setHeader(
    "Permissions-Policy",
    "geolocation=(self),midi=(self),sync-xhr=(self),microphone=(self),camera=(self),magnetometer=(self),gyroscope=(self),fullscreen=(self),payment=(self),usb=(self)",
  );
  next();
});

app.use(morgan("combined"));

const baseUrl = "https://blog.terminaldweller.com";

// rendering a post is slow, so only do it again if the post has changed
const rendered = new Map();

function renderBody(post) {
  const cached = rendered.get(post.slug);
  if (cached && cached.body === post.body) {
    return cached.html;
  }
  const html = mit.render(post.body);
  rendered.set(post.slug, { body: post.body, html: html });
  return html;
}

// pass errors on to the error handler, otherwise the request never gets an answer
function handle(fn) {
  return (req, res, next) => fn(req, res, next).catch(next);
}

function sendPost(res, post) {
  const html = renderBody(post);
  res.render("index.ejs", {
    cache: true,
    data: {
      title: post.title,
      blogHttp: html,
      hasMath: html.includes('class="katex'),
      lastUpdatedAt: post.lastUpdatedAt,
      keywords: post.keywords,
    },
  });
}

async function sitemapUrls() {
  const posts = await model.blogPost.find({}).select("slug lastUpdatedAt");
  return [
    "/",
    "/about",
    "/archive",
    ...posts.map((post) => ({
      url: "/posts/" + post.slug,
      lastMod: new Date(post.lastUpdatedAt),
    })),
  ];
}

app.get("/health", (req, res) => {
  res.type("application/json");
  let response = { isOK: "True", error: "" };
  res.send(response);
});

app.get("/about", (req, res) => {
  res.type("text/html");
  res.sendFile(path.join(__dirname, "static/about.html"));
});

app.get(
  "/archive",
  handle(async (req, res) => {
    const blogPosts = await model.blogPost.find({}).select("title slug");
    res.render("archive.ejs", { cache: true, data: { blogPosts: blogPosts } });
  }),
);

app.get("/robots.txt", (req, res) => {
  res.type("text/plain");
  let robots_txt = "Sitemap: " + baseUrl + "/sitemap.xml\n";
  robots_txt += "User-agent: *\n";
  robots_txt += "Disallow: \n";
  robots_txt += "Crawl-Delay: 20";
  res.send(robots_txt);
});

app.get(
  "/rss/feed",
  handle(async (req, res) => {
    const posts = await model.blogPost
      .find({})
      .sort("-lastUpdatedAt")
      .select("title slug lastUpdatedAt teaser");
    res.type("application/rss+xml");
    res.render("rss_feed_v2.pug", { cache: true, posts: posts });
  }),
);

app.get(
  "/posts/:postName",
  handle(async (req, res, next) => {
    const post = await model.blogPost.findOne({ slug: req.params.postName });
    return post ? sendPost(res, post) : next();
  }),
);

app.get(
  "/tags/:tagName",
  handle(async (req, res, next) => {
    const blogPosts = await model.blogPost
      .find({ keywords: req.params.tagName })
      .select("title slug");
    if (!blogPosts.length) {
      return next();
    }
    res.render("tags.ejs", { cache: true, data: { blogPosts: blogPosts } });
  }),
);

app.get(
  "/$",
  handle(async (req, res, next) => {
    const post = await model.blogPost.findOne({}).sort({ $natural: -1 });
    return post ? sendPost(res, post) : next();
  }),
);

app.use(sitemap(sitemapUrls, baseUrl));

app.use((req, res) => {
  return res.status(404).send({ message: "Path " + req.url + " not found!" });
});

// express only treats this as an error handler if it has all four arguments
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  console.error(err);
  if (res.headersSent) {
    return next(err);
  }
  const status = err.status || 500;
  return res
    .status(status)
    .send({ error: status < 500 ? "bad request" : "internal error" });
});

app.listen(9000, () => console.log("Server is running on port 9000"));
