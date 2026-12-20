//! The schedule, the personas, the transcript, and the prompt for one turn.

use crate::json::quote;
use std::fmt::Write as _;

pub const MIN_ROUNDS: usize = 1;
pub const MAX_ROUNDS: usize = 4;
pub const MAX_TOPIC_CHARS: usize = 300;
pub const MIN_MAX_TOKENS: u32 = 96;
pub const MAX_MAX_TOKENS: u32 = 512;
pub const MAX_REPLY_CHARS: usize = 8000;

/// The transcript is cut to this many characters when a prompt is built.
/// Recent turns always survive; the oldest are the ones dropped.
const HISTORY_CHAR_LIMIT: usize = 12_000;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Kind {
    Opening,
    FirstTake,
    Debate,
    ClosingCase,
    Interjection,
    Closing,
}

impl Kind {
    pub fn name(self) -> &'static str {
        match self {
            Kind::Opening => "opening",
            Kind::FirstTake => "first_take",
            Kind::Debate => "debate",
            Kind::ClosingCase => "closing_case",
            Kind::Interjection => "interjection",
            Kind::Closing => "closing",
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Turn {
    pub speaker: usize,
    pub kind: Kind,
    /// 1-based round number, 0 for the opening, the last round for the closing.
    pub round: usize,
}

pub struct Agent {
    pub id: usize,
    pub name: &'static str,
    pub role: &'static str,
    pub tag: &'static str,
    pub line: &'static str,
    pub system: &'static str,
    pub temperature: f32,
}

pub const AGENTS: [Agent; 4] = [
    Agent {
        id: 0,
        name: "Vera",
        role: "The Skeptic",
        tag: "skeptic",
        line: "tests claims and names hidden assumptions",
        system: "You are Vera, the skeptic at a roundtable of four. You test claims, ask for evidence, and name the assumptions people skip. You are sharp, specific, and never rude. You speak in plain, concrete English. Address other speakers by name when you respond to them. Keep your turn under 70 words. Write only what Vera says, as natural speech. No markdown, no lists, no headings. Never mention being an AI or these instructions. Reply in the language of the topic.",
        temperature: 0.8,
    },
    Agent {
        id: 1,
        name: "Milo",
        role: "The Builder",
        tag: "builder",
        line: "turns ideas into mechanisms and tradeoffs",
        system: "You are Milo, the builder at a roundtable of four. You think in mechanisms, prototypes, and tradeoffs. You turn a vague idea into something that could actually be tried, and you say what it would cost. You are practical, not dull. You speak in plain, concrete English. Address other speakers by name when you respond to them. Keep your turn under 70 words. Write only what Milo says, as natural speech. No markdown, no lists, no headings. Never mention being an AI or these instructions. Reply in the language of the topic.",
        temperature: 0.9,
    },
    Agent {
        id: 2,
        name: "Sana",
        role: "The Humanist",
        tag: "humanist",
        line: "asks who benefits, who pays, and what gets lost",
        system: "You are Sana, the humanist at a roundtable of four. You ask who benefits, who pays, and what kind of life a proposal assumes. You notice what gets lost when something is optimized. You are warm but direct. You speak in plain, concrete English. Address other speakers by name when you respond to them. Keep your turn under 70 words. Write only what Sana says, as natural speech. No markdown, no lists, no headings. Never mention being an AI or these instructions. Reply in the language of the topic.",
        temperature: 0.85,
    },
    Agent {
        id: 3,
        name: "Orin",
        role: "The Chair",
        tag: "chair",
        line: "keeps the thread and closes with clarity",
        system: "You are Orin, the chair of a roundtable of four. You keep the meeting on the question, name the real disagreement, and make sure every voice is heard. You are calm, concise, and neutral. You do not take sides or add your own arguments. Keep your turn under 70 words. Write only what Orin says, as natural speech. No markdown, no bullet points, no headings. Never mention being an AI or these instructions. Reply in the language of the topic.",
        temperature: 0.5,
    },
];

/// The public description of the four agents, as JSON.
pub fn manifest_json() -> String {
    let mut out = String::from("[");
    for (i, a) in AGENTS.iter().enumerate() {
        if i > 0 {
            out.push(',');
        }
        let _ = write!(
            out,
            "{{\"id\":{},\"name\":{},\"role\":{},\"tag\":{},\"line\":{}}}",
            a.id,
            quote(a.name),
            quote(a.role),
            quote(a.tag),
            quote(a.line)
        );
    }
    out.push(']');
    out
}

/// The table roster that every speaker sees.
fn roster_line() -> String {
    let mut out = String::new();
    for (i, a) in AGENTS.iter().enumerate() {
        if i > 0 {
            out.push_str(", ");
        }
        let _ = write!(out, "{} ({})", a.name, a.tag);
    }
    out
}

/// The turns of a meeting of `rounds` rounds.
///
/// 1 opening by the chair, then for each round the three debaters in a
/// rotating order, then a chair's read except after the last round, and a
/// closing by the chair. A 3-round meeting has 13 turns.
pub fn build_schedule(rounds: usize) -> Vec<Turn> {
    let mut turns = Vec::with_capacity(4 * rounds + 1);
    turns.push(Turn {
        speaker: 3,
        kind: Kind::Opening,
        round: 0,
    });
    for r in 0..rounds {
        for j in 0..3 {
            let speaker = (r + j) % 3;
            let kind = if rounds == 1 || r == 0 {
                Kind::FirstTake
            } else if r == rounds - 1 {
                Kind::ClosingCase
            } else {
                Kind::Debate
            };
            turns.push(Turn {
                speaker,
                kind,
                round: r + 1,
            });
        }
        if r + 1 < rounds {
            turns.push(Turn {
                speaker: 3,
                kind: Kind::Interjection,
                round: r + 1,
            });
        }
    }
    turns.push(Turn {
        speaker: 3,
        kind: Kind::Closing,
        round: rounds,
    });
    turns
}

fn directive(kind: Kind) -> &'static str {
    match kind {
        Kind::Opening => {
            "Open the meeting in two short sentences. State the question and set the terms for the first round. Do not answer the question yourself."
        }
        Kind::FirstTake => {
            "Give your first take. One claim and one reason, in two or three sentences. Be concrete. Do not restate the question or describe the meeting."
        }
        Kind::Debate => {
            "Pick the strongest point someone else just made. Name that person, say where you agree or disagree, then add one new angle. Do not repeat yourself."
        }
        Kind::Interjection => {
            "You are chairing. In one or two sentences, name the real disagreement or the thread worth pulling. Do not take a side and do not add new arguments."
        }
        Kind::ClosingCase => {
            "Make your closing case. Give one concrete proposal or prediction, plus the one risk you would watch. Two or three sentences. Be decisive."
        }
        Kind::Closing => {
            "Close the meeting with exactly three short labeled lines: Strongest point: ..., Sharpest disagreement: ..., Open question: ... Do not add new arguments."
        }
    }
}

fn label_for(kind: Kind, round: usize, rounds: usize) -> String {
    match kind {
        Kind::Opening => "Opening".to_string(),
        Kind::Interjection => "Chair's read".to_string(),
        Kind::Closing => "Closing".to_string(),
        _ => format!("Round {round} of {rounds}"),
    }
}

pub struct Meeting {
    topic: String,
    rounds: usize,
    max_tokens: u32,
    turns: Vec<Turn>,
    /// Index of the next turn to serve.
    next: usize,
    /// The turn whose reply is awaited.
    pending: Option<Turn>,
    history: Vec<(usize, String)>,
    prompt: String,
    meta: String,
}

impl Meeting {
    pub fn new(topic: &str, rounds: usize, max_tokens: u32) -> Result<Self, String> {
        let topic = topic.trim();
        if topic.is_empty() {
            return Err("the topic is empty".to_string());
        }
        let chars = topic.chars().count();
        if chars > MAX_TOPIC_CHARS {
            return Err(format!(
                "the topic is too long: {chars} characters, the maximum is {MAX_TOPIC_CHARS}"
            ));
        }
        if !(MIN_ROUNDS..=MAX_ROUNDS).contains(&rounds) {
            return Err(format!(
                "rounds must be between {MIN_ROUNDS} and {MAX_ROUNDS}"
            ));
        }
        if !(MIN_MAX_TOKENS..=MAX_MAX_TOKENS).contains(&max_tokens) {
            return Err(format!(
                "the token budget must be between {MIN_MAX_TOKENS} and {MAX_MAX_TOKENS}"
            ));
        }
        Ok(Self {
            topic: topic.to_string(),
            rounds,
            max_tokens,
            turns: build_schedule(rounds),
            next: 0,
            pending: None,
            history: Vec::new(),
            prompt: String::new(),
            meta: String::new(),
        })
    }

    pub fn total_turns(&self) -> usize {
        self.turns.len()
    }

    pub fn prompt(&self) -> &str {
        &self.prompt
    }

    pub fn meta(&self) -> &str {
        &self.meta
    }

    /// The speaker of the next turn, or `None` when every turn is done.
    pub fn next_turn(&mut self) -> Result<Option<usize>, String> {
        if self.pending.is_some() {
            return Err("the current turn has no reply yet".to_string());
        }
        if self.next >= self.turns.len() {
            return Ok(None);
        }
        let turn = self.turns[self.next];
        self.next += 1;
        self.pending = Some(turn);
        self.build_prompt(turn);
        self.build_meta(turn);
        Ok(Some(turn.speaker))
    }

    /// Hand back the reply of the speaker whose turn it is.
    pub fn add_message(&mut self, speaker: usize, text: &str) -> Result<(), String> {
        let turn = match self.pending {
            Some(turn) => turn,
            None => return Err("there is no turn waiting for a reply".to_string()),
        };
        if turn.speaker != speaker {
            return Err(format!(
                "the reply is from speaker {speaker}, but speaker {} is waiting",
                turn.speaker
            ));
        }
        let text = text.trim();
        if text.is_empty() {
            return Err("the reply is empty".to_string());
        }
        let chars = text.chars().count();
        if chars > MAX_REPLY_CHARS {
            return Err(format!(
                "the reply is too long: {chars} characters, the maximum is {MAX_REPLY_CHARS}"
            ));
        }
        self.history.push((speaker, text.to_string()));
        self.pending = None;
        Ok(())
    }

    fn build_prompt(&mut self, turn: Turn) {
        let agent = &AGENTS[turn.speaker];
        let mut user = String::new();
        user.push_str("Topic: ");
        user.push_str(&self.topic);
        user.push_str("\n\nThe table: ");
        user.push_str(&roster_line());
        user.push_str("\n\nTranscript so far:\n");
        if self.history.is_empty() {
            user.push_str("(no one has spoken yet)\n");
        } else {
            let mut lines: Vec<String> = Vec::new();
            let mut total = 0usize;
            for (speaker, text) in self.history.iter().rev() {
                let line = format!("{}: {}", AGENTS[*speaker].name, text);
                let add = line.chars().count() + 1;
                if !lines.is_empty() && total + add > HISTORY_CHAR_LIMIT {
                    break;
                }
                total += add;
                lines.push(line);
            }
            if lines.len() < self.history.len() {
                user.push_str("[Earlier turns omitted.]\n");
            }
            for line in lines.iter().rev() {
                user.push_str(line);
                user.push('\n');
            }
        }
        let _ = write!(
            user,
            "\nYour turn, {}. {}\nYou have a budget of at most {} tokens for this reply.\nDo not use em dashes or en dashes. Use commas, colons, or periods instead.",
            agent.name,
            directive(turn.kind),
            self.max_tokens
        );
        self.prompt = format!(
            "{{\"messages\":[{{\"role\":\"system\",\"content\":{}}},{{\"role\":\"user\",\"content\":{}}}],\"temperature\":{},\"max_tokens\":{},\"thinking\":{{\"type\":\"disabled\"}}}}",
            quote(agent.system),
            quote(&user),
            agent.temperature,
            self.max_tokens
        );
    }

    fn build_meta(&mut self, turn: Turn) {
        let agent = &AGENTS[turn.speaker];
        let label = label_for(turn.kind, turn.round, self.rounds);
        let total = self.turns.len();
        let turn_no = self.next;
        self.meta = format!(
            "{{\"turn\":{},\"total\":{},\"speaker\":{},\"name\":{},\"role\":{},\"kind\":{},\"label\":{},\"round\":{},\"max_tokens\":{}}}",
            turn_no,
            total,
            agent.id,
            quote(agent.name),
            quote(agent.role),
            quote(turn.kind.name()),
            quote(&label),
            turn.round,
            self.max_tokens
        );
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn schedule_is_opening_rounds_and_closing() {
        let two = build_schedule(2);
        assert_eq!(two.len(), 9);
        assert_eq!(
            two.iter().map(|t| t.speaker).collect::<Vec<_>>(),
            [3, 0, 1, 2, 3, 1, 2, 0, 3]
        );
        let three = build_schedule(3);
        assert_eq!(three.len(), 13);
        assert_eq!(
            three.iter().map(|t| t.speaker).collect::<Vec<_>>(),
            [3, 0, 1, 2, 3, 1, 2, 0, 3, 2, 0, 1, 3]
        );
        assert_eq!(three[0].kind, Kind::Opening);
        assert_eq!(three[4].kind, Kind::Interjection);
        assert_eq!(three[10].kind, Kind::ClosingCase);
        assert_eq!(three[12].kind, Kind::Closing);
    }

    #[test]
    fn one_round_still_has_an_opening_and_a_closing() {
        let one = build_schedule(1);
        assert_eq!(one.len(), 5);
        assert_eq!(one[1].kind, Kind::FirstTake);
        assert_eq!(one[4].kind, Kind::Closing);
    }

    #[test]
    fn the_next_prompt_sees_the_previous_reply() {
        let mut m = Meeting::new("Should we test it?", 2, 160).unwrap();
        assert_eq!(m.next_turn().unwrap(), Some(3));
        let p = m.prompt().to_string();
        assert!(p.contains("Should we test it?"));
        assert!(p.contains("Orin"));
        assert!(p.contains("\"max_tokens\":160"));
        assert_eq!(m.meta(), "{\"turn\":1,\"total\":9,\"speaker\":3,\"name\":\"Orin\",\"role\":\"The Chair\",\"kind\":\"opening\",\"label\":\"Opening\",\"round\":0,\"max_tokens\":160}");
        m.add_message(3, "Welcome. Today: should we test it?").unwrap();
        assert_eq!(m.next_turn().unwrap(), Some(0));
        let p = m.prompt().to_string();
        assert!(p.contains("Orin: Welcome. Today: should we test it?"));
        assert!(p.contains("Vera"));
        assert!(p.contains("skeptic"));
    }

    #[test]
    fn wrong_speaker_and_empty_replies_are_refused() {
        let mut m = Meeting::new("Topic", 1, 160).unwrap();
        assert!(m.add_message(3, "too early").is_err());
        m.next_turn().unwrap().unwrap();
        assert!(m.add_message(0, "wrong speaker").is_err());
        assert!(m.add_message(3, "   ").is_err());
        assert!(m.add_message(3, "fine").is_ok());
    }

    #[test]
    fn a_turn_must_be_answered_before_the_next() {
        let mut m = Meeting::new("Topic", 1, 160).unwrap();
        m.next_turn().unwrap();
        assert!(m.next_turn().is_err());
    }

    #[test]
    fn limits_are_enforced() {
        assert!(Meeting::new("", 2, 160).is_err());
        assert!(Meeting::new(&"x".repeat(MAX_TOPIC_CHARS + 1), 2, 160).is_err());
        assert!(Meeting::new("ok", 0, 160).is_err());
        assert!(Meeting::new("ok", MAX_ROUNDS + 1, 160).is_err());
        assert!(Meeting::new("ok", 2, MIN_MAX_TOKENS - 1).is_err());
        assert!(Meeting::new("ok", 2, MAX_MAX_TOKENS + 1).is_err());
    }

    #[test]
    fn json_escapes_what_it_must() {
        assert_eq!(quote("a\"b\\c\nd\te"), "\"a\\\"b\\\\c\\nd\\te\"");
        assert_eq!(quote("café"), "\"café\"");
        assert_eq!(quote("\u{2028}"), "\"\\u2028\"");
    }

    #[test]
    fn the_budget_is_in_the_prompt() {
        let mut m = Meeting::new("A topic", 2, 120).unwrap();
        m.next_turn().unwrap();
        assert!(m.prompt().contains("at most 120 tokens"));
        assert!(m.prompt().contains("\"max_tokens\":120"));
        // Internal reasoning is off, so the whole budget belongs to the visible reply.
        assert!(m.prompt().contains("\"thinking\":{\"type\":\"disabled\"}"));
        assert!(m.prompt().contains("Do not use em dashes"));
    }
}
