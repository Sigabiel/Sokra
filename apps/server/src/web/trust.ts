import type { SourceTrust, WebSettings } from "@sokra/shared";

/**
 * A built-in judgement of web sources by their site, across fields: technology, sciences, medicine,
 * law, humanities. Unknown sites are "unrated"; the researcher then judges who stands behind the page
 * (`credible`), and the source rule in research/runner.ts weighs both. The learner can always allow or
 * block sites in Settings, which beats everything here.
 */

/**
 * Official documentation, standards bodies, specifications, universities and research institutes,
 * scholarly publishers and indexes, public bodies, legal texts.
 */
const PRIMARY = [
  // Standards and specifications
  "rfc-editor.org",
  "ietf.org",
  "w3.org",
  "whatwg.org",
  "iso.org",
  "nist.gov",
  "ieee.org",
  "acm.org",
  "unicode.org",
  "ecma-international.org",
  // Papers, preprints, scholarly publishers and indexes
  "arxiv.org",
  "biorxiv.org",
  "medrxiv.org",
  "ssrn.com",
  "doi.org",
  "nature.com",
  "science.org",
  "springer.com",
  "link.springer.com",
  "sciencedirect.com",
  "elsevier.com",
  "wiley.com",
  "tandfonline.com",
  "sagepub.com",
  "degruyter.com",
  "degruyterbrill.com",
  "brill.com",
  "cambridge.org",
  "oup.com",
  "jstor.org",
  "plos.org",
  "frontiersin.org",
  "mdpi.com",
  "ncbi.nlm.nih.gov",
  "europepmc.org",
  "semanticscholar.org",
  "scholar.archive.org",
  "openedition.org",
  "persee.fr",
  "cairn.info",
  // Research institutes and academies
  "mpg.de",
  "fraunhofer.de",
  "helmholtz.de",
  "leibniz-gemeinschaft.de",
  "dfg.de",
  "cnrs.fr",
  "inria.fr",
  "cern.ch",
  "embl.org",
  "royalsociety.org",
  "oeaw.ac.at",
  // Universities whose domains carry no academic suffix
  "ethz.ch",
  "epfl.ch",
  "uzh.ch",
  "unibas.ch",
  "unibe.ch",
  "unige.ch",
  "unil.ch",
  "unifr.ch",
  "unisg.ch",
  "tum.de",
  "lmu.de",
  "hu-berlin.de",
  "fu-berlin.de",
  "rwth-aachen.de",
  "kit.edu",
  "tuwien.at",
  "univie.ac.at",
  "uva.nl",
  "uu.nl",
  "leidenuniv.nl",
  "ku.dk",
  "utoronto.ca",
  "mcgill.ca",
  "ubc.ca",
  "anu.edu.au",
  "ocw.mit.edu",
  // Public bodies and law
  "who.int",
  "oecd.org",
  "un.org",
  "unesco.org",
  "worldbank.org",
  "imf.org",
  "europa.eu",
  "bund.de",
  "destatis.de",
  "gesetze-im-internet.de",
  "bundesverfassungsgericht.de",
  "admin.ch",
  "gv.at",
  "legislation.gov.uk",
  // Official documentation (technology)
  "developer.mozilla.org",
  "docs.python.org",
  "kernel.org",
  "man7.org",
  "kubernetes.io",
  "docs.docker.com",
  "git-scm.com",
  "learn.microsoft.com",
  "docs.aws.amazon.com",
  "cloud.google.com",
  "developer.apple.com",
  "docs.github.com",
  "opencontainers.org",
  "postgresql.org",
  "sqlite.org",
  "nodejs.org",
  "rust-lang.org",
  "go.dev",
  "openjdk.org",
  "terraform.io",
  "developer.hashicorp.com",
  "opentelemetry.io",
  "prometheus.io",
  "nginx.org",
  "apache.org",
];

/**
 * Established reference works (scholarly encyclopedias, dictionaries), textbooks, science
 * journalism and public broadcasters' knowledge sections, well-known authors.
 */
const REFERENCE = [
  // Encyclopedias and scholarly references
  "wikipedia.org",
  "britannica.com",
  "plato.stanford.edu",
  "iep.utm.edu",
  "rep.routledge.com",
  "philpapers.org",
  "oxfordreference.com",
  "oxfordbibliographies.com",
  "encyclopedia.com",
  "scholarpedia.org",
  "brockhaus.de",
  "spektrum.de",
  "lexikon.stangl.eu",
  "hls-dhs-dss.ch",
  "deutsche-biographie.de",
  "historicum.net",
  "philosophie.ch",
  "mathworld.wolfram.com",
  "ncatlab.org",
  "planetmath.org",
  "encyclopediaofmath.org",
  "msdmanuals.com",
  "nhs.uk",
  "mayoclinic.org",
  "investopedia.com",
  // Dictionaries
  "duden.de",
  "dwds.de",
  "wiktionary.org",
  "etymonline.com",
  "merriam-webster.com",
  "oed.com",
  "dictionary.cambridge.org",
  // Textbooks and courses
  "wikibooks.org",
  "wikiversity.org",
  "openstax.org",
  "khanacademy.org",
  "oreilly.com",
  "betterexplained.com",
  // Science journalism, essays by researchers, public broadcasters' knowledge sections
  "scientificamerican.com",
  "quantamagazine.org",
  "newscientist.com",
  "theconversation.com",
  "aeon.co",
  "bpb.de",
  "planet-wissen.de",
  "quarks.de",
  "deutschlandfunk.de",
  "deutschlandfunkkultur.de",
  "br-alpha.de",
  "bbc.co.uk",
  "pbs.org",
  // Technology
  "martinfowler.com",
  "sre.google",
  "dora.dev",
  "cncf.io",
  "owasp.org",
];

/** Suffixes that mark a university, research or government site in many countries. */
const PRIMARY_SUFFIXES = [
  ".edu",
  ".gov",
  ".mil",
  ".int",
  ".ac.uk",
  ".ac.at",
  ".ac.jp",
  ".ac.nz",
  ".ac.za",
  ".ac.kr",
  ".ac.il",
  ".ac.in",
  ".edu.au",
  ".edu.cn",
  ".edu.br",
  ".gov.uk",
  ".gc.ca",
];

/**
 * Host labels that mark a university in German-speaking countries and elsewhere: "uni-due.de",
 * "www.philosophie.uni-muenchen.de", "tu-dresden.de", "univ-paris1.fr".
 */
const ACADEMIC_LABEL = /^(uni|tu|th|fh|hs|ph|univ|universitaet|universitat|universidad|universita)-/;

function academicHost(host: string): boolean {
  if (PRIMARY_SUFFIXES.some((s) => host.endsWith(s))) return true;
  return host.split(".").some((label) => ACADEMIC_LABEL.test(label));
}

export function siteOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return "";
  }
}

/** Whether a host is the given domain or one of its subdomains ("docs.x.org" matches "x.org"). */
export function matchesDomain(host: string, domain: string): boolean {
  const d = domain
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .replace(/\/.*$/, "");
  return d !== "" && (host === d || host.endsWith(`.${d}`));
}

/** How far a page can be trusted, or "blocked" when the learner blocked its site. */
export function judgeSource(url: string, web: WebSettings): SourceTrust | "blocked" {
  const host = siteOf(url);
  if (!host) return "unrated";
  if (web.block.some((d) => matchesDomain(host, d))) return "blocked";
  if (web.allow.some((d) => matchesDomain(host, d))) return "primary";
  if (REFERENCE.some((d) => matchesDomain(host, d))) return "reference";
  if (PRIMARY.some((d) => matchesDomain(host, d))) return "primary";
  if (academicHost(host)) return "primary";
  return "unrated";
}

/** Cleans a list of domains typed by the learner: one per entry, lower case, no scheme or path. */
export function cleanDomains(list: string[]): string[] {
  const out = list
    .flatMap((l) => l.split(/[\s,]+/))
    .map((d) =>
      d
        .trim()
        .toLowerCase()
        .replace(/^https?:\/\//, "")
        .replace(/^www\./, "")
        .replace(/\/.*$/, ""),
    )
    .filter((d) => /^[a-z0-9.-]+\.[a-z0-9-]+$/.test(d));
  return [...new Set(out)].slice(0, 200);
}
