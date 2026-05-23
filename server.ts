import express from "express";
import { createServer as createViteServer } from "vite";
import path from "path";
import fs from "fs";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  const PORT = 3000;

  let vite: any;
  if (process.env.NODE_ENV !== "production") {
    vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
  }

  // Sitemap Generator
  app.get("/sitemap.xml", async (req, res) => {
    try {
      const firebaseConfigPath = path.resolve(process.cwd(), "firebase-applet-config.json");
      if (!fs.existsSync(firebaseConfigPath)) {
        return res.status(404).send("Config not found");
      }
      
      const firebaseConfig = JSON.parse(fs.readFileSync(firebaseConfigPath, "utf-8"));
      const projectIds = [
        firebaseConfig.projectId
      ];

      const protocol = req.headers['x-forwarded-proto'] || 'http';
      const baseUrl = `${protocol}://${req.headers.host}`;
      let xml = `<?xml version="1.0" encoding="UTF-8"?>\n`;
      xml += `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n`;
      
      // Static pages
      const staticPages = ["/", "/about", "/profile", "/admin"];
      staticPages.forEach(p => {
        xml += `  <url>\n    <loc>${baseUrl}${p}</loc>\n    <changefreq>daily</changefreq>\n    <priority>1.0</priority>\n  </url>\n`;
      });

      // Fetch polls and all candidates under them
      for (const projectId of projectIds) {
        try {
          const response = await fetch(`https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/polls`);
          if (response.ok) {
            const data: any = await response.json();
            if (data.documents) {
              for (const doc of data.documents) {
                const slug = doc.fields?.slug?.stringValue;
                const pollId = doc.name.split('/').pop();
                if (slug) {
                  // Add poll URLs
                  xml += `  <url>\n    <loc>${baseUrl}/?page=home&amp;poll=${slug}</loc>\n    <changefreq>daily</changefreq>\n    <priority>0.9</priority>\n  </url>\n`;
                  xml += `  <url>\n    <loc>${baseUrl}/poll/${slug}</loc>\n    <changefreq>daily</changefreq>\n    <priority>0.9</priority>\n  </url>\n`;

                  // Fetch and add candidates for this poll
                  try {
                    const candResponse = await fetch(`https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/polls/${pollId}/candidates?pageSize=100`);
                    if (candResponse.ok) {
                      const candData: any = await candResponse.json();
                      if (candData.documents) {
                        candData.documents.forEach((candDoc: any) => {
                          const candName = candDoc.fields?.name?.stringValue;
                          if (candName) {
                            const candidateSlug = candName.trim().replace(/\s+/g, '.');
                            xml += `  <url>\n    <loc>${baseUrl}/?page=home&amp;poll=${slug}&amp;candidate=${candidateSlug}</loc>\n    <changefreq>daily</changefreq>\n    <priority>0.8</priority>\n  </url>\n`;
                            xml += `  <url>\n    <loc>${baseUrl}/poll/${slug}/candidate/${candidateSlug}</loc>\n    <changefreq>daily</changefreq>\n    <priority>0.8</priority>\n  </url>\n`;
                          }
                        });
                      }
                    }
                  } catch (err) {
                    console.error(`Error querying candidate collection in sitemap:`, err);
                  }
                }
              }
            }
          }
        } catch (e) {
          console.error(`Error fetching polls for sitemap from ${projectId}:`, e);
        }
      }

      xml += `</urlset>`;
      res.header('Content-Type', 'application/xml');
      res.send(xml);
    } catch (error) {
      console.error("Sitemap error:", error);
      res.status(500).send("Error generating sitemap");
    }
  });

  // Polls JSON Cache / Static backup Endpoint
  app.get("/api/polls-data.json", async (req, res) => {
    try {
      let projectId = "";
      let databaseId = "(default)";

      try {
        const firebaseTsPath = path.resolve(process.cwd(), "src/lib/firebase.ts");
        if (fs.existsSync(firebaseTsPath)) {
          const firebaseTsContent = fs.readFileSync(firebaseTsPath, "utf-8");
          const projectMatch = firebaseTsContent.match(/projectId:\s*["']([^"']+)["']/);
          if (projectMatch && projectMatch[1]) {
            projectId = projectMatch[1];
          }
        }
      } catch (err) {
        console.warn("Failed checking projectId:", err);
      }

      try {
        const firebaseConfigPath = path.resolve(process.cwd(), "firebase-applet-config.json");
        if (fs.existsSync(firebaseConfigPath)) {
          const firebaseConfig = JSON.parse(fs.readFileSync(firebaseConfigPath, "utf-8"));
          if (!projectId) projectId = firebaseConfig.projectId;
          if (projectId === firebaseConfig.projectId && firebaseConfig.firestoreDatabaseId) {
            databaseId = firebaseConfig.firestoreDatabaseId;
          }
        }
      } catch (err) {
        console.warn("Failed checking config json:", err);
      }

      if (!projectId) {
        projectId = "cybertech-updates"; // Fallback default
      }

      const pollsResponse = await fetch(`https://firestore.googleapis.com/v1/projects/${projectId}/databases/${databaseId}/documents/polls?pageSize=100`);
      if (!pollsResponse.ok) {
        throw new Error(`Failed to fetch polls: ${pollsResponse.statusText}`);
      }

      const data: any = await pollsResponse.json();
      const pollsList: any[] = [];

      if (data.documents) {
        for (const doc of data.documents) {
          const fields = doc.fields || {};
          const pollId = doc.name.split('/').pop();
          
          const pollItem: any = {
            id: pollId,
            title: fields.title?.stringValue || "",
            slug: fields.slug?.stringValue || "",
            description: fields.description?.stringValue || "",
            bannerURL: fields.bannerURL?.stringValue || "https://i.ibb.co/dsjrFSGN/e209faed7d3d.png",
            category: fields.category?.stringValue || "",
            isPublished: (fields.isPublished && fields.isPublished.booleanValue !== undefined) ? fields.isPublished.booleanValue : true,
            isSpecial: (fields.isSpecial && fields.isSpecial.booleanValue !== undefined) ? fields.isSpecial.booleanValue : false,
            createdAt: fields.createdAt?.timestampValue || "",
            endDate: fields.endDate?.timestampValue || fields.endDate?.stringValue || "",
            candidates: []
          };

          try {
            const candResponse = await fetch(`https://firestore.googleapis.com/v1/projects/${projectId}/databases/${databaseId}/documents/polls/${pollId}/candidates?pageSize=100`);
            if (candResponse.ok) {
              const candData: any = await candResponse.json();
              if (candData.documents) {
                pollItem.candidates = candData.documents.map((cDoc: any) => {
                  const cFields = cDoc.fields || {};
                  return {
                    id: cDoc.name.split('/').pop(),
                    name: cFields.name?.stringValue || "",
                    photoURL: cFields.photoURL?.stringValue || "",
                    slogan: cFields.slogan?.stringValue || "",
                    bio: cFields.bio?.stringValue || "",
                    voteCount: parseInt(cFields.voteCount?.integerValue || cFields.voteCount?.doubleValue || "0") || 0,
                    viewCount: parseInt(cFields.viewCount?.integerValue || cFields.viewCount?.doubleValue || "0") || 0,
                    position: parseInt(cFields.position?.integerValue || cFields.position?.doubleValue || "1") || 1
                  };
                });
              }
            }
          } catch (e) {
            console.error(`Error fetching candidates for poll ${pollId}:`, e);
          }

          pollsList.push(pollItem);
        }
      }

      try {
        const publicDir = path.resolve(process.cwd(), "public");
        if (fs.existsSync(publicDir)) {
          fs.writeFileSync(path.join(publicDir, "polls-data.json"), JSON.stringify(pollsList, null, 2), "utf-8");
        }
        
        const distDir = path.resolve(process.cwd(), "dist");
        if (fs.existsSync(distDir)) {
          fs.writeFileSync(path.join(distDir, "polls-data.json"), JSON.stringify(pollsList, null, 2), "utf-8");
        }
      } catch (saveErr) {
        console.warn("Failed saving static polls-data.json:", saveErr);
      }

      res.setHeader("Content-Type", "application/json");
      res.setHeader("Access-Control-Allow-Origin", "*");
      res.json(pollsList);
    } catch (err: any) {
      console.error("Backup JSON retrieval error:", err);
      const fallbackPath = path.resolve(process.cwd(), "public/polls-data.json");
      if (fs.existsSync(fallbackPath)) {
        return res.sendFile(fallbackPath);
      }
      res.status(500).json({ error: err.message || "Failed to generate backups" });
    }
  });

  // API or Meta injection logic
  app.get("*", async (req, res, next) => {
    const url = req.originalUrl;
    
    // Check if we want to serve HTML
    const acceptHeader = req.headers.accept || '';
    const isHtmlRequest = acceptHeader.includes('text/html');
    
    // Check if it's a social bot crawler
    const userAgent = req.headers['user-agent'] || '';
    const isBot = /Twitterbot|facebookexternalhit|Facebot|WhatsApp|TelegramBot|Slackbot|Discordbot|LinkedInBot|Pinterest|RedditBot|Applebot|Googlebot|bingbot|Viber|ViberBot|SkypeShell|MicroMessenger/i.test(userAgent);

    // If it's not a bot, and not requesting HTML (e.g., requesting raw assets), let the server pass it on
    // In production, we do meta injection for all HTML/document requests to ensure instant accurate metadata.
    // In development/preview, we limit it to bots to maintain high Vite performance.
    const isProd = process.env.NODE_ENV === "production";
    const shouldInject = isBot || (isHtmlRequest && isProd) || (url === '/' && isProd);

    if (!shouldInject) {
        if (process.env.NODE_ENV !== "production") {
            return next(); // Let Vite handle it
        } else {
            return res.sendFile(path.join(process.cwd(), 'dist', 'index.html'));
        }
    }

    // SSR Meta Injection
    try {
      let template = fs.readFileSync(
        path.resolve(process.cwd(), process.env.NODE_ENV === "production" ? "dist/index.html" : "index.html"),
        "utf-8"
      );

      if (process.env.NODE_ENV !== "production" && vite) {
        template = await vite.transformIndexHtml(url, template);
      }

      // Default values (Uganda Votes)
      let title = "Uganda Votes | Professional Polling Platform";
      let description = "Secure, transparent, and accessible digital voting for Uganda.";
      let image = "https://i.ibb.co/dsjrFSGN/e209faed7d3d.png"; // Official Uganda Votes Logo

      // Detect Poll/Candidate from URL
      // Pattern 1: ?page=home&poll=SLUG&candidate=ID
      // Pattern 2: /poll/SLUG or /poll/SLUG/candidate/ID
      const params = new URLSearchParams(url.split('?')[1] || '');
      let pollSlug = params.get('poll');
      let candidateId = params.get('candidate');

      // Check for clean URL patterns
      const pollMatch = url.match(/\/poll\/([^\/\?]+)/);
      if (pollMatch && !pollSlug) {
        pollSlug = pollMatch[1];
      }
      const candidateMatch = url.match(/\/poll\/[^\/]+\/candidate\/([^\/\?]+)/);
      if (candidateMatch && !candidateId) {
        candidateId = candidateMatch[1];
      }

      if (pollSlug) {
        try {
            let projectId = "";
            let databaseId = "(default)";

            // 1. Try to read production project configuration from src/lib/firebase.ts
            try {
              const firebaseTsPath = path.resolve(process.cwd(), "src/lib/firebase.ts");
              if (fs.existsSync(firebaseTsPath)) {
                const firebaseTsContent = fs.readFileSync(firebaseTsPath, "utf-8");
                const projectMatch = firebaseTsContent.match(/projectId:\s*["']([^"']+)["']/);
                if (projectMatch && projectMatch[1]) {
                  projectId = projectMatch[1];
                }
              }
            } catch (err) {
              console.warn("Failed to check src/lib/firebase.ts for projectId config:", err);
            }

            // 2. Try to read firebase-applet-config.json as fallback / local sandbox config
            try {
              const firebaseConfigPath = path.resolve(process.cwd(), "firebase-applet-config.json");
              if (fs.existsSync(firebaseConfigPath)) {
                const firebaseConfig = JSON.parse(fs.readFileSync(firebaseConfigPath, "utf-8"));
                if (!projectId) {
                  projectId = firebaseConfig.projectId;
                }
                if (projectId === firebaseConfig.projectId && firebaseConfig.firestoreDatabaseId) {
                  databaseId = firebaseConfig.firestoreDatabaseId;
                }
              }
            } catch (err) {
              console.warn("Failed to check firebase-applet-config.json configurations:", err);
            }

            if (!projectId) {
              projectId = "cybertech-updates"; // safe default
            }

            // 3. Fetch Poll by Slug using query from Firestore (dynamically resolved projectId and databaseId)
            const pollQueryResponse = await fetch(`https://firestore.googleapis.com/v1/projects/${projectId}/databases/${databaseId}/documents:runQuery`, {
                method: 'POST',
                body: JSON.stringify({
                    structuredQuery: {
                        from: [{ collectionId: 'polls' }],
                        where: {
                            fieldFilter: {
                                field: { fieldPath: 'slug' },
                                op: 'EQUAL',
                                value: { stringValue: pollSlug }
                            }
                        },
                        limit: 1
                    }
                })
            });

            if (pollQueryResponse.ok) {
                const results: any = await pollQueryResponse.json();
                const pollDoc = results.find((r: any) => r.document)?.document;
                
                if (pollDoc) {
                    const fields = pollDoc.fields;
                    title = `${fields.title?.stringValue || 'Poll'} | Uganda Votes`;
                    description = fields.description?.stringValue || description;
                    image = fields.bannerURL?.stringValue || image;
                    
                    const pollId = pollDoc.name.split('/').pop();

                    // 4. Fetch Candidate details if requested
                    if (candidateId && pollId) {
                        let candidateFound = false;
                        let candFields: any = null;

                        const isDirectId = !candidateId.includes('.') && candidateId.length >= 15;
                        if (isDirectId) {
                            const candResponse = await fetch(`https://firestore.googleapis.com/v1/projects/${projectId}/databases/${databaseId}/documents/polls/${pollId}/candidates/${candidateId}`);
                            if (candResponse.ok) {
                                const candData: any = await candResponse.json();
                                candFields = candData.fields;
                                candidateFound = true;
                            }
                        }

                        if (!candidateFound) {
                            try {
                                const listResponse = await fetch(`https://firestore.googleapis.com/v1/projects/${projectId}/databases/${databaseId}/documents/polls/${pollId}/candidates?pageSize=100`);
                                if (listResponse.ok) {
                                    const listData: any = await listResponse.json();
                                    if (listData.documents) {
                                        const match = listData.documents.find((doc: any) => {
                                            const docId = doc.name.split('/').pop();
                                            if (docId.toLowerCase() === candidateId.toLowerCase()) return true;

                                            const dFields = doc.fields || {};
                                            const candName = dFields.name?.stringValue || '';
                                            const slugName = candName.trim().toLowerCase().replace(/\s+/g, '.');
                                            if (slugName === candidateId.toLowerCase()) return true;

                                            const dottedName = candName.trim().toLowerCase().replace(/[^a-zA-Z0-9]/g, '.');
                                            if (dottedName === candidateId.toLowerCase()) return true;

                                            const hyphenName = candName.trim().toLowerCase().replace(/[^a-zA-Z0-9]/g, '-');
                                            if (hyphenName === candidateId.toLowerCase().replace(/\./g, '-')) return true;

                                            return false;
                                        });

                                        if (match) {
                                            candFields = match.fields;
                                            candidateFound = true;
                                        }
                                    }
                                }
                            } catch (e) {
                                console.error(`Error querying candidate candidates list for slug lookup:`, e);
                            }
                        }

                        if (candidateFound && candFields) {
                            const name = candFields.name?.stringValue || 'Candidate';
                            title = `${name} | ${fields.title?.stringValue || 'Poll'} | Uganda Votes`;
                            description = `Vote for ${name} in the ${fields.title?.stringValue || 'Poll'}. ${candFields.slogan?.stringValue || ''}`;
                            image = candFields.photoURL?.stringValue || image;
                        }
                    }
                }
            }
        } catch (e) {
            console.error("Meta injection error:", e);
        }
      }

      // Dynamic URL construction for absolute sharing safety (handling multiple ports/domains)
      const originHost = req.headers.host || 'ugandavotes.netlify.app';
      const parsedUrl = `https://${originHost}${url}`;

      // Inject into template
      const metaTags = [
        { key: 'title', content: title },
        { key: 'og:title', content: title },
        { key: 'og:description', content: description },
        { key: 'og:image', content: image },
        { key: 'og:url', content: parsedUrl },
        { key: 'twitter:title', content: title },
        { key: 'twitter:description', content: description },
        { key: 'twitter:image', content: image },
        { key: 'twitter:url', content: parsedUrl },
        { key: 'twitter:card', content: 'summary_large_image' }
      ];

      // Swapping original default favicons to dynamic one if necessary
      if (image && image !== "https://i.ibb.co/dsjrFSGN/e209faed7d3d.png") {
        template = template.replace(/href="https:\/\/i\.ibb\.co\/dsjrFSGN\/e209faed7d3d\.png"/gi, `href="${image}"`);
      }

      metaTags.forEach(tag => {
        if (tag.key === 'title') {
            template = template.replace(/<title>.*?<\/title>/i, `<title>${tag.content}</title>`);
        } else {
            // Try to replace existing tags with either name or property
            const nameRegex = new RegExp(`<meta name="${tag.key.replace(':', '\\:')}" content=".*?"\\s*\\/?>`, 'i');
            const propRegex = new RegExp(`<meta property="${tag.key.replace(':', '\\:')}" content=".*?"\\s*\\/?>`, 'i');
            
            if (nameRegex.test(template)) {
                template = template.replace(nameRegex, `<meta name="${tag.key}" content="${tag.content}" />`);
            } else if (propRegex.test(template)) {
                template = template.replace(propRegex, `<meta property="${tag.key}" content="${tag.content}" />`);
            } else {
                // If not found, append to head
                template = template.replace('</head>', `  <meta property="${tag.key}" content="${tag.content}" />\n</head>`);
            }
        }
      });

      res.status(200).set({ "Content-Type": "text/html" }).end(template);
    } catch (e) {
      if (process.env.NODE_ENV !== "production" && vite) {
        vite.ssrFixStacktrace(e);
      }
      console.error(e);
      res.status(500).end("Internal Server Error");
    }
  });

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
