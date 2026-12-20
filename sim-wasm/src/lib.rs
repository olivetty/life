//! The heavy loop of life: one Game of Life generation with four owners.
//!
//! The grid lives in this module's linear memory. The worker asks for one
//! buffer with `alloc`, keeps its pointer, and calls `life_step` on every
//! tick. The step reads the current grid and writes the next one.

use std::slice;

/// Allocate `len` bytes of guest memory. The host keeps the pointer.
#[no_mangle]
pub extern "C" fn alloc(len: usize) -> *mut u8 {
    let mut buffer = Vec::<u8>::with_capacity(len);
    let ptr = buffer.as_mut_ptr();
    std::mem::forget(buffer);
    ptr
}

/// One generation. `cells` is read, `next` is written, and `agents` points at
/// eight f32 values: four x positions, then four y positions, in grid space.
///
/// Ownership: a cell that stays alive keeps its owner. A birth takes the
/// majority owner among its three live neighbours. A tie goes to the nearest
/// agent. A dead cell is 0, an owned live cell is 1..=4.
#[no_mangle]
pub extern "C" fn life_step(
    cells_ptr: *const u8,
    next_ptr: *mut u8,
    cols: u32,
    rows: u32,
    agents_ptr: *const f32,
) {
    let cols = cols as usize;
    let rows = rows as usize;
    if cols == 0 || rows == 0 {
        return;
    }
    let Some(size) = cols.checked_mul(rows) else {
        return;
    };
    // SAFETY: the host allocates both grids for cols * rows bytes and keeps
    // them alive for the whole call. agents points at 8 f32 values.
    let cells = unsafe { slice::from_raw_parts(cells_ptr, size) };
    let next = unsafe { slice::from_raw_parts_mut(next_ptr, size) };
    let agent = unsafe { slice::from_raw_parts(agents_ptr, 8) };

    for y in 0..rows {
        let y0 = y.saturating_sub(1);
        let y1 = (y + 1).min(rows - 1);
        for x in 0..cols {
            let x0 = x.saturating_sub(1);
            let x1 = (x + 1).min(cols - 1);
            let mut n = 0u8;
            let mut counts = [0u8; 4];
            for ny in y0..=y1 {
                let row = ny * cols;
                for nx in x0..=x1 {
                    if nx == x && ny == y {
                        continue;
                    }
                    let v = cells[row + nx];
                    if v != 0 {
                        n += 1;
                        counts[(v - 1) as usize] += 1;
                    }
                }
            }

            let self_state = cells[y * cols + x];
            let out = if self_state != 0 {
                if n == 2 || n == 3 {
                    self_state
                } else {
                    0
                }
            } else if n == 3 {
                let mut best = 0u8;
                let mut owner = 0usize;
                let mut ties = 0u8;
                for (i, count) in counts.iter().enumerate() {
                    if *count > best {
                        best = *count;
                        owner = i;
                        ties = 1;
                    } else if *count == best {
                        ties += 1;
                    }
                }
                if ties > 1 {
                    let mut best_d = f32::INFINITY;
                    for i in 0..4 {
                        let dx = agent[i] - x as f32;
                        let dy = agent[i + 4] - y as f32;
                        let d = dx * dx + dy * dy;
                        if d < best_d {
                            best_d = d;
                            owner = i;
                        }
                    }
                }
                (owner + 1) as u8
            } else {
                0
            };
            next[y * cols + x] = out;
        }
    }
}


#[cfg(test)]
mod tests {
    use super::life_step;

    const COLS: usize = 5;
    const ROWS: usize = 5;

    fn run(cells: &[u8], agents: [f32; 8]) -> Vec<u8> {
        let mut next = vec![0u8; cells.len()];
        life_step(
            cells.as_ptr(),
            next.as_mut_ptr(),
            COLS as u32,
            ROWS as u32,
            agents.as_ptr(),
        );
        next
    }

    fn empty() -> Vec<u8> {
        vec![0u8; COLS * ROWS]
    }

    fn at(cells: &mut [u8], x: usize, y: usize, value: u8) {
        cells[y * COLS + x] = value;
    }

    #[test]
    fn a_blinker_blinks() {
        let mut cells = empty();
        for x in 1..=3 {
            at(&mut cells, x, 2, 1);
        }
        let next = run(&cells, [0.0; 8]);
        for y in 1..=3 {
            assert_eq!(next[y * COLS + 2], 1, "vertical bar at ({}, {})", 2, y);
        }
        for x in 1..=3 {
            if x == 2 {
                continue;
            }
            assert_eq!(next[2 * COLS + x], 0, "old horizontal cell at ({}, 2)", x);
        }
    }

    #[test]
    fn a_block_stays_put_and_keeps_its_owner() {
        let mut cells = empty();
        for (x, y) in [(1, 1), (2, 1), (1, 2), (2, 2)] {
            at(&mut cells, x, y, 2);
        }
        let next = run(&cells, [0.0; 8]);
        for (x, y) in [(1, 1), (2, 1), (1, 2), (2, 2)] {
            assert_eq!(next[y * COLS + x], 2, "block at ({}, {})", x, y);
        }
    }

    #[test]
    fn a_birth_takes_the_majority_owner() {
        let mut cells = empty();
        at(&mut cells, 1, 1, 1); // owner 0
        at(&mut cells, 1, 2, 1); // owner 0
        at(&mut cells, 2, 1, 2); // owner 1
        let next = run(&cells, [0.0; 8]);
        assert_eq!(next[2 * COLS + 2], 1, "birth with two owner-0 neighbours");
    }

    #[test]
    fn a_tie_goes_to_the_nearest_agent() {
        let mut cells = empty();
        at(&mut cells, 1, 1, 1); // owner 0
        at(&mut cells, 1, 2, 2); // owner 1
        at(&mut cells, 2, 1, 3); // owner 2
        let agents = [
            0.0, 2.0, 0.0, 0.0, // x: owner 1 sits at (2, 3)
            0.0, 3.0, 0.0, 0.0, // y
        ];
        let next = run(&cells, agents);
        assert_eq!(next[2 * COLS + 2], 2, "birth owned by the nearest agent");
    }

    #[test]
    fn a_lonely_cell_dies() {
        let mut cells = empty();
        at(&mut cells, 2, 2, 4);
        let next = run(&cells, [0.0; 8]);
        assert_eq!(next[2 * COLS + 2], 0);
    }
}
