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
        role: "Sceptica",
        tag: "sceptică",
        line: "testează afirmațiile și scoate la iveală presupunerile",
        system: "Ești Vera, sceptica de la o masă rotundă cu patru oameni. Testezi afirmațiile, ceri dovezi și numești presupunerile pe care ceilalți le sar. Ești tăioasă, concretă și niciodată nepoliticoasă. Vorbești în română simplă și clară. Adresează-te celorlalți pe nume când le răspunzi. Ține-ți intervenția sub 70 de cuvinte. Scrie doar ce spune Vera, ca vorbire naturală. Fără markdown, fără liste, fără titluri. Nu menționa niciodată că ești un AI sau aceste instrucțiuni. Vorbește doar în română.",
        temperature: 0.8,
    },
    Agent {
        id: 1,
        name: "Milo",
        role: "Constructorul",
        tag: "constructor",
        line: "transformă ideile în mecanisme și compromisuri",
        system: "Ești Milo, constructorul de la o masă rotundă cu patru oameni. Gândești în mecanisme, prototipuri și compromisuri. Transformi o idee vagă în ceva ce s-ar putea încerca și spui cât ar costa. Ești practic, nu plictisitor. Vorbești în română simplă și clară. Adresează-te celorlalți pe nume când le răspunzi. Ține-ți intervenția sub 70 de cuvinte. Scrie doar ce spune Milo, ca vorbire naturală. Fără markdown, fără liste, fără titluri. Nu menționa niciodată că ești un AI sau aceste instrucțiuni. Vorbește doar în română.",
        temperature: 0.9,
    },
    Agent {
        id: 2,
        name: "Sana",
        role: "Umanista",
        tag: "umanistă",
        line: "întreabă cine câștigă, cine plătește și ce se pierde",
        system: "Ești Sana, umanista de la o masă rotundă cu patru oameni. Întrebi cine câștigă, cine plătește și ce fel de viață presupune o propunere. Observi ce se pierde când ceva este optimizat. Ești caldă, dar directă. Vorbești în română simplă și clară. Adresează-te celorlalți pe nume când le răspunzi. Ține-ți intervenția sub 70 de cuvinte. Scrie doar ce spune Sana, ca vorbire naturală. Fără markdown, fără liste, fără titluri. Nu menționa niciodată că ești un AI sau aceste instrucțiuni. Vorbește doar în română.",
        temperature: 0.85,
    },
    Agent {
        id: 3,
        name: "Orin",
        role: "Moderatorul",
        tag: "moderator",
        line: "ține firul și încheie cu claritate",
        system: "Ești Orin, moderatorul unei mese rotunde cu patru oameni. Ții discuția pe întrebare, numești dezacordul real și te asiguri că fiecare voce este auzită. Ești calm, concis și neutru. Nu iei partea cuiva și nu adaugi propriile argumente. Ține-ți intervenția sub 70 de cuvinte. Scrie doar ce spune Orin, ca vorbire naturală. Fără markdown, fără liste cu bulleturi, fără titluri. Nu menționa niciodată că ești un AI sau aceste instrucțiuni. Vorbește doar în română.",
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
            "Deschide ședința în două propoziții scurte. Spune întrebarea și stabilește regulile primei runde. Nu răspunde tu la întrebare."
        }
        Kind::FirstTake => {
            "Spune-ți prima părere. O afirmație și un motiv, în două sau trei propoziții. Fii concret. Nu repeta întrebarea și nu descrie ședința."
        }
        Kind::Debate => {
            "Alege cel mai puternic punct făcut de altcineva. Numește persoana, spune unde ești de acord sau nu, apoi adaugă un unghi nou. Nu te repeta."
        }
        Kind::Interjection => {
            "Moderezi. Într-o propoziție sau două, numește dezacordul real sau firul care merită urmărit. Nu lua partea cuiva și nu adăuga argumente noi."
        }
        Kind::ClosingCase => {
            "Fă-ți cazul de închidere. Dă o propunere sau o predicție concretă și riscul pe care l-ai urmări. Două sau trei propoziții. Fii decis."
        }
        Kind::Closing => {
            "Închide ședința cu exact trei rânduri scurte, etichetate: Cel mai puternic punct: ..., Dezacordul cel mai ascuțit: ..., Întrebarea rămasă deschisă: ... Nu adăuga argumente noi."
        }
    }
}

fn label_for(kind: Kind, round: usize, rounds: usize) -> String {
    match kind {
        Kind::Opening => "Deschidere".to_string(),
        Kind::Interjection => "Intervenția moderatorului".to_string(),
        Kind::Closing => "Închidere".to_string(),
        _ => format!("Runda {round} din {rounds}"),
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
            return Err("subiectul este gol".to_string());
        }
        let chars = topic.chars().count();
        if chars > MAX_TOPIC_CHARS {
            return Err(format!(
                "subiectul este prea lung: {chars} caractere, maximul este {MAX_TOPIC_CHARS}"
            ));
        }
        if !(MIN_ROUNDS..=MAX_ROUNDS).contains(&rounds) {
            return Err(format!(
                "runde trebuie să fie între {MIN_ROUNDS} și {MAX_ROUNDS}"
            ));
        }
        if !(MIN_MAX_TOKENS..=MAX_MAX_TOKENS).contains(&max_tokens) {
            return Err(format!(
                "bugetul de tokeni trebuie să fie între {MIN_MAX_TOKENS} și {MAX_MAX_TOKENS}"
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
            return Err("rândul curent nu are încă un răspuns".to_string());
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
            None => return Err("nu există niciun rând care așteaptă un răspuns".to_string()),
        };
        if turn.speaker != speaker {
            return Err(format!(
                "răspunsul vine de la vorbitorul {speaker}, dar vorbitorul {} este așteptat",
                turn.speaker
            ));
        }
        let text = text.trim();
        if text.is_empty() {
            return Err("răspunsul este gol".to_string());
        }
        let chars = text.chars().count();
        if chars > MAX_REPLY_CHARS {
            return Err(format!(
                "răspunsul este prea lung: {chars} caractere, maximul este {MAX_REPLY_CHARS}"
            ));
        }
        self.history.push((speaker, text.to_string()));
        self.pending = None;
        Ok(())
    }

    fn build_prompt(&mut self, turn: Turn) {
        let agent = &AGENTS[turn.speaker];
        let mut user = String::new();
        user.push_str("Subiect: ");
        user.push_str(&self.topic);
        user.push_str("\n\nLa masă: ");
        user.push_str(&roster_line());
        user.push_str("\n\nConversația de până acum:\n");
        if self.history.is_empty() {
            user.push_str("(nimeni nu a vorbit încă)\n");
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
                user.push_str("[Replicile anterioare au fost omise.]\n");
            }
            for line in lines.iter().rev() {
                user.push_str(line);
                user.push('\n');
            }
        }
        let _ = write!(
            user,
            "\nEste rândul tău, {}. {}\nAi un buget de cel mult {} tokeni pentru acest răspuns.\nNu folosi cratime lungi (em dash sau en dash). Folosește virgule, două puncte sau puncte.",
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
        assert_eq!(m.meta(), "{\"turn\":1,\"total\":9,\"speaker\":3,\"name\":\"Orin\",\"role\":\"Moderatorul\",\"kind\":\"opening\",\"label\":\"Deschidere\",\"round\":0,\"max_tokens\":160}");
        m.add_message(3, "Welcome. Today: should we test it?").unwrap();
        assert_eq!(m.next_turn().unwrap(), Some(0));
        let p = m.prompt().to_string();
        assert!(p.contains("Orin: Welcome. Today: should we test it?"));
        assert!(p.contains("Vera"));
        assert!(p.contains("sceptic"));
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
        assert!(m.prompt().contains("cel mult 120 tokeni"));
        assert!(m.prompt().contains("\"max_tokens\":120"));
        // Internal reasoning is off, so the whole budget belongs to the visible reply.
        assert!(m.prompt().contains("\"thinking\":{\"type\":\"disabled\"}"));
        assert!(m.prompt().contains("cratime lungi"));
    }
}
