import { firebaseConfig } from "./firebase-config.js";
import { initializeApp } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js";
import {
  getFirestore, collection, doc, query, orderBy, onSnapshot,
  addDoc, deleteDoc, serverTimestamp
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";

const container = document.getElementById("cards");
const statusEl = document.getElementById("cards-status");
const addButton = document.getElementById("add-card-button");
const cardDialog = document.getElementById("card-dialog");
const cardForm = document.getElementById("card-form");
const cardError = document.getElementById("card-error");
const saveButton = document.getElementById("save-card-button");
const listSection = document.getElementById("card-list-section");
const listEl = document.getElementById("card-list");
const showAllWrap = document.getElementById("show-all-wrap");

// ---------- Fade in as things scroll into view ----------
const observer = "IntersectionObserver" in window
  ? new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add("visible");
          observer.unobserve(entry.target); // only fade in once
        }
      });
    }, { threshold: 0.15, rootMargin: "0px 0px -40px 0px" })
  : null;

function fadeIn(el) {
  if (observer) observer.observe(el);
  else el.classList.add("visible");
}

document.querySelectorAll(".fade-in").forEach(fadeIn);

function showStatus(message) {
  statusEl.textContent = message;
  statusEl.hidden = !message;
}

// ---------- Spotify links ----------
function getSpotifyTrackId(link) {
  const match = link.match(
    /(?:open\.spotify\.com\/(?:intl-[a-z-]+\/)?(?:embed\/)?track\/|spotify:track:)([A-Za-z0-9]{22})/i
  );
  return match ? match[1] : null;
}

function makeSpotifyPlayer(trackId) {
  const iframe = document.createElement("iframe");
  iframe.src = "https://open.spotify.com/embed/track/" + trackId;
  iframe.width = "100%";
  iframe.height = "152";
  iframe.loading = "lazy";
  iframe.allow = "autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture";
  iframe.title = "Spotify song";
  const wrap = document.createElement("div");
  wrap.className = "card-player";
  wrap.appendChild(iframe);
  return wrap;
}

// ---------- Card links ----------
// A card's link is your site address with #card-ID on the end.
function getLinkedCardId() {
  const match = window.location.hash.match(/^#card-(.+)$/);
  return match ? decodeURIComponent(match[1]) : "";
}

function cardLink(id) {
  return window.location.origin + window.location.pathname + "#card-" + id;
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch (error) {
    window.prompt("Copy this link:", text);
    return false;
  }
}

// ---------- Show the cards ----------
const cardElements = new Map(); // card id → element on the page
const listItems = new Map();    // card id → list entry
let latestSnapshot = null;
const cardColors = new Set([
  "#f7d9d7",
  "#fff1d6",
  "#e7def8",
  "#dcefe6",
  "#f8d8bd"
]);

function buildCard(id, data) {
  const card = document.createElement("article");
  card.className = "card fade-in";
  card.id = "card-" + id;

  const decoration = document.createElement("div");
  decoration.className = "card-decoration";
  decoration.setAttribute("aria-hidden", "true");
  const title = document.createElement("h3");
  const note = document.createElement("p");

  const share = document.createElement("button");
  share.type = "button";
  share.className = "card-share";
  share.textContent = "Copy link";
  share.addEventListener("click", async function () {
    const ok = await copyText(cardLink(id));
    if (ok) {
      share.textContent = "Link copied ♡";
      setTimeout(function () { share.textContent = "Copy link"; }, 2000);
    }
  });

  const remove = document.createElement("button");
  remove.type = "button";
  remove.className = "card-delete";
  remove.textContent = "Delete";
  remove.addEventListener("click", async function () {
    if (!window.confirm("Delete this card? This can't be undone.")) return;
    remove.disabled = true;
    try {
      await deleteDoc(doc(db, "cards", id));
    } catch (error) {
      console.error(error);
      remove.disabled = false;
      window.alert("Couldn't delete the card right now. Please try again.");
    }
  });

  const actions = document.createElement("div");
  actions.className = "card-actions";
  actions.append(share);

  card.append(remove, decoration, title, note, actions);

  fillCard(card, data);
  return card;
}

function fillCard(card, data) {
  const decoration = card.querySelector(".card-decoration");
  const decorationValue = typeof data.decoration === "string" ? data.decoration : "";
  decoration.textContent = decorationValue;
  decoration.hidden = !decorationValue;
  card.style.backgroundColor = cardColors.has(data.color) ? data.color : "";
  card.querySelector("h3").textContent = data.title || "";
  card.querySelector("p").textContent = data.note || "";

  const storedTrackId = typeof data.trackId === "string" && /^[A-Za-z0-9]{22}$/.test(data.trackId)
    ? data.trackId : "";
  const trackId = storedTrackId
    || (typeof data.spotifyLink === "string" ? getSpotifyTrackId(data.spotifyLink) : "")
    || "";
  if (card.dataset.trackId !== trackId) {
    card.dataset.trackId = trackId;
    const oldPlayer = card.querySelector(".card-player");
    if (oldPlayer) oldPlayer.remove();
    if (trackId) {
      // keep the player above the buttons
      card.insertBefore(makeSpotifyPlayer(trackId), card.querySelector(".card-actions"));
    }
  }
}

function buildListItem(id, data) {
  const li = document.createElement("li");
  const a = document.createElement("a");
  a.href = "#card-" + id;
  a.textContent = data.title || "Untitled";
  li.appendChild(a);
  return li;
}

function renderCards(snapshot) {
  latestSnapshot = snapshot;
  const seen = new Set();

  snapshot.docs.forEach(function (docSnap, index) {
    const data = docSnap.data({ serverTimestamps: "estimate" });
    let card = cardElements.get(docSnap.id);

    if (card) {
      fillCard(card, data);
    } else {
      card = buildCard(docSnap.id, data);
      cardElements.set(docSnap.id, card);
      fadeIn(card);
    }
    seen.add(docSnap.id);

    // Only move a card if it's in the wrong spot (moving reloads its player)
    if (container.children[index] !== card) {
      container.insertBefore(card, container.children[index] || null);
    }

    // The list at the bottom of the page
    let item = listItems.get(docSnap.id);
    if (item) {
      item.querySelector("a").textContent = data.title || "Untitled";
    } else {
      item = buildListItem(docSnap.id, data);
      listItems.set(docSnap.id, item);
    }
    if (listEl.children[index] !== item) {
      listEl.insertBefore(item, listEl.children[index] || null);
    }
  });

  cardElements.forEach(function (card, id) {
    if (!seen.has(id)) {
      card.remove();
      cardElements.delete(id);
    }
  });

  listItems.forEach(function (item, id) {
    if (!seen.has(id)) {
      item.remove();
      listItems.delete(id);
    }
  });

  listSection.hidden = snapshot.empty;
  applyLinkedCard();

  if (snapshot.empty) {
    showStatus("No cards yet. Add the first one! ♡");
  } else if (getLinkedCardId() && !cardElements.has(getLinkedCardId())) {
    showStatus("That card couldn't be found.");
  } else {
    showStatus("");
  }
}

// ---------- Show just one card when a card link is opened ----------
function applyLinkedCard() {
  const linkedId = getLinkedCardId();
  const found = linkedId && cardElements.has(linkedId);

  cardElements.forEach(function (card, id) {
    card.hidden = !!found && id !== linkedId;
  });
  showAllWrap.hidden = !found;
  listSection.hidden = !!found || !latestSnapshot || latestSnapshot.empty;

  if (found) {
    window.scrollTo({ top: 0 });
  }
}

window.addEventListener("hashchange", function () {
  applyLinkedCard();
  if (getLinkedCardId() && latestSnapshot && !cardElements.has(getLinkedCardId())) {
    showStatus("That card couldn't be found.");
  } else if (latestSnapshot && !latestSnapshot.empty) {
    showStatus("");
  }
});

document.getElementById("show-all-button").addEventListener("click", function () {
  history.pushState("", document.title, window.location.pathname + window.location.search);
  applyLinkedCard();
  showStatus("");
});

// ---------- Connect to Firebase ----------
let db = null;

if (!firebaseConfig.projectId || firebaseConfig.projectId.startsWith("PASTE_")) {
  showStatus("Almost ready: fill in firebase-config.js to show the cards.");
  addButton.disabled = true;
} else {
  db = getFirestore(initializeApp(firebaseConfig));
  showStatus("Loading…");

  const newestFirst = query(collection(db, "cards"), orderBy("createdAt", "desc"));
  onSnapshot(newestFirst, renderCards, function (error) {
    console.error(error);
    showStatus("Couldn't load the cards right now. Please try again later.");
  });
}

// ---------- Add button ----------
addButton.addEventListener("click", function () {
  openCardForm();
});

// ---------- New card form ----------
function openCardForm() {
  cardForm.reset();
  cardError.textContent = "";
  saveButton.disabled = false;
  cardDialog.showModal();
  cardForm.elements.title.focus();
}

cardForm.addEventListener("submit", async function (event) {
  event.preventDefault();
  cardError.textContent = "";

  const title = cardForm.elements.title.value.trim();
  const note = cardForm.elements.note.value.trim();
  const link = cardForm.elements.spotify.value.trim();
  const decoration = cardForm.elements.decoration.value;
  const color = cardForm.elements.color.value;

  if (!title || !note) {
    cardError.textContent = "Please add a title and a note.";
    return;
  }

  let trackId = "";
  if (link) {
    trackId = getSpotifyTrackId(link);
    if (!trackId) {
      cardError.textContent =
        "That doesn't look like a Spotify song link. In Spotify, tap Share → Copy Song Link on a song (not an album or playlist).";
      return;
    }
  }

  saveButton.disabled = true;

  try {
    await addDoc(collection(db, "cards"), {
      title: title,
      note: note,
      decoration: decoration,
      color: color,
      spotifyLink: link,
      trackId: trackId,
      createdAt: serverTimestamp()
    });
    cardDialog.close();
  } catch (error) {
    console.error(error);
    cardError.textContent = "Couldn't save right now. Please try again.";
    saveButton.disabled = false;
  }
});

// Cancel buttons and tapping outside a dialog close it
document.querySelectorAll("[data-close]").forEach(function (button) {
  button.addEventListener("click", function () { button.closest("dialog").close(); });
});
cardDialog.addEventListener("click", function (event) {
  if (event.target === cardDialog) cardDialog.close();
});