#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::{
    env,
    ffi::OsString,
    fs,
    path::{Path, PathBuf},
    process::{Command, Stdio},
    sync::{
        atomic::{AtomicBool, Ordering},
        mpsc::{self, Receiver},
        Arc, Mutex,
    },
    thread,
    time::{Duration, Instant},
};

use eframe::egui;
use muda::{Menu, MenuEvent, MenuItem, PredefinedMenuItem};
use tray_icon::{Icon, TrayIconBuilder};
use windows::{
    core::{w, PCWSTR},
    Win32::Foundation::{CloseHandle, HANDLE},
    Win32::System::Threading::{
        CreateEventW, OpenEventW, SetEvent, EVENT_MODIFY_STATE, SYNCHRONIZATION_ACCESS_RIGHTS,
    },
};
use winreg::{enums::HKEY_CURRENT_USER, RegKey};

const BRIDGE_URL: &str = "http://127.0.0.1:5174";
const WEBSITE_URL: &str = "https://devilwolfpt.github.io/Neuria-chat/";
const MUTEX_NAME: PCWSTR = w!("Local\\NeuriaCloudBridgeRustLauncher");
const ACTIVATION_EVENT_NAME: PCWSTR = w!("Local\\NeuriaCloudBridgeRustActivate");
const EMBEDDED_PACKAGE: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/bridge-package.zip"));
static EXIT_REQUESTED: AtomicBool = AtomicBool::new(false);

#[derive(Clone, Copy, PartialEq, Default)]
enum Page {
    #[default]
    Overview,
    Models,
    Settings,
    Diagnostics,
}

#[derive(Clone)]
struct Model {
    id: String,
    provider: String,
}

#[derive(Default)]
struct AppState {
    running: bool,
    busy: bool,
    startup: bool,
    active_page: Page,
    selected_model: String,
    status_text: String,
    error_text: String,
    models: Vec<Model>,
    models_loading: bool,
}

struct BridgeApp {
    state: Arc<Mutex<AppState>>,
    activation_rx: Receiver<AppCommand>,
    tray_items: TrayMenuItems,
}

enum AppCommand {
    Activate,
}

struct TrayMenuItems {
    status: MenuItem,
    start: MenuItem,
    stop: MenuItem,
    startup: MenuItem,
}

struct TrayMenuState {
    status: String,
    start_text: &'static str,
    stop_text: &'static str,
    startup_text: &'static str,
    start_enabled: bool,
    stop_enabled: bool,
}

fn tray_menu_state(state: &AppStateSnapshot) -> TrayMenuState {
    let status = if state.busy {
        state.status_text.as_str()
    } else if state.running {
        "Ligada"
    } else {
        "Desligada"
    };
    TrayMenuState {
        status: format!("Estado da ponte: {status}"),
        start_text: if state.busy && state.status_text.starts_with("A iniciar") {
            "A iniciar ponte…"
        } else if state.busy {
            "A processar…"
        } else if state.running {
            "Ponte ligada"
        } else {
            "Iniciar ponte"
        },
        stop_text: if state.busy && state.status_text.starts_with("A parar") {
            "A parar ponte…"
        } else if state.busy {
            "A processar…"
        } else if state.running {
            "Parar ponte"
        } else {
            "Ponte parada"
        },
        startup_text: if state.startup {
            "Arranque com Windows: ativo"
        } else {
            "Arranque com Windows: desligado"
        },
        start_enabled: !state.busy && !state.running,
        stop_enabled: !state.busy && state.running,
    }
}

impl TrayMenuItems {
    fn sync(&self, state: &AppStateSnapshot) {
        let menu_state = tray_menu_state(state);
        self.status.set_text(menu_state.status);
        self.start.set_text(menu_state.start_text);
        self.stop.set_text(menu_state.stop_text);
        self.start.set_enabled(menu_state.start_enabled);
        self.stop.set_enabled(menu_state.stop_enabled);
        self.startup.set_text(menu_state.startup_text);
    }
}

impl eframe::App for BridgeApp {
    fn update(&mut self, ctx: &egui::Context, _frame: &mut eframe::Frame) {
        if ctx.input(|input| input.viewport().close_requested()) {
            ctx.send_viewport_cmd(egui::ViewportCommand::CancelClose);
            if !EXIT_REQUESTED.load(Ordering::SeqCst) {
                ctx.send_viewport_cmd(egui::ViewportCommand::Visible(false));
            }
        }
        while let Ok(event) = MenuEvent::receiver().try_recv() {
            match event.id().as_ref() {
                "open_app" => {
                    ctx.send_viewport_cmd(egui::ViewportCommand::Visible(true));
                    ctx.send_viewport_cmd(egui::ViewportCommand::Focus);
                }
                "open_site" => {
                    let _ = open::that(WEBSITE_URL);
                    continue;
                }
                "start" => start_async(self.state.clone(), Some(ctx.clone())),
                "stop" => stop_async(self.state.clone(), Some(ctx.clone())),
                "startup" => {
                    let mut guard = self.state.lock().unwrap();
                    let enabled = !guard.startup;
                    match set_startup_enabled(enabled) {
                        Ok(_) => guard.startup = enabled,
                        Err(error) => guard.error_text = error,
                    }
                    drop(guard);
                    ctx.request_repaint();
                    continue;
                }
                "exit" => {
                    exit_and_stop(ctx);
                    continue;
                }
                _ => continue,
            };
        }
        while let Ok(command) = self.activation_rx.try_recv() {
            match command {
                AppCommand::Activate => {
                    ctx.send_viewport_cmd(egui::ViewportCommand::Visible(true));
                    ctx.send_viewport_cmd(egui::ViewportCommand::Focus);
                }
            }
        }

        let state = self.state.lock().unwrap().clone_state();
        self.tray_items.sync(&state);
        egui::CentralPanel::default()
            .frame(egui::Frame::central_panel(&ctx.style()).fill(color::CANVAS))
            .show(ctx, |ui| {
                egui::Frame::new()
                    .fill(color::SURFACE)
                    .inner_margin(egui::Margin::symmetric(18, 9))
                    .show(ui, |ui| {
                        ui.horizontal(|ui| {
                            let (mark, _) =
                                ui.allocate_exact_size(egui::vec2(34.0, 34.0), egui::Sense::hover());
                            ui.painter()
                                .rect_filled(mark, 9.0, color::VIOLET_WASH);
                            paint_icon(
                                ui.painter(),
                                mark.shrink(8.0),
                                Glyph::Bridge,
                                color::VIOLET,
                            );
                            ui.vertical(|ui| {
                                ui.label(egui::RichText::new("Neuria").strong().size(14.0));
                                ui.label(
                                    egui::RichText::new("Bridge · Windows")
                                        .color(color::MUTED)
                                        .size(10.0),
                                );
                            });
                            ui.add_space(16.0);
                            status_badge(ui, state.running, state.busy);
                            ui.with_layout(
                                egui::Layout::right_to_left(egui::Align::Center),
                                |ui| {
                                    if ui
                                        .add(
                                            egui::Button::new("Abrir Neuria Chat")
                                                .fill(color::SURFACE_RAISED)
                                                .stroke(egui::Stroke::new(1.0_f32, color::BORDER))
                                                .corner_radius(7.0)
                                                .min_size(egui::vec2(152.0, 34.0)),
                                        )
                                        .clicked()
                                    {
                                        let _ = open::that(WEBSITE_URL);
                                    }
                                },
                            );
                        });
                    });
                ui.add_space(1.0);
                let compact_navigation = ui.available_width() < 960.0;
                let workspace_size = ui.available_size();
                let sidebar_width = if compact_navigation { 58.0 } else { 184.0 };
                let sidebar_height = workspace_size.y;
                let content_width = (workspace_size.x - sidebar_width - 1.0).max(0.0);
                ui.horizontal_top(|ui| {
                    ui.allocate_ui_with_layout(
                        egui::vec2(sidebar_width, sidebar_height),
                        egui::Layout::top_down(egui::Align::Min),
                        |sidebar_slot| {
                            egui::Frame::new()
                                .fill(color::SURFACE)
                                .inner_margin(egui::Margin::symmetric(
                                    if compact_navigation { 7 } else { 10 },
                                    14,
                                ))
                                .show(sidebar_slot, |sidebar| {
                                    sidebar.with_layout(
                                        egui::Layout::top_down(egui::Align::Min),
                                        |sidebar| {
                                            if !compact_navigation {
                                                sidebar.label(
                                                    egui::RichText::new("NEURIA BRIDGE")
                                                        .color(color::MUTED)
                                                        .size(9.0)
                                                        .strong(),
                                                );
                                                sidebar.add_space(14.0);
                                            }
                                            for (page, glyph, label) in [
                                                (Page::Overview, Glyph::Overview, "Visão geral"),
                                                (Page::Models, Glyph::Models, "Modelos cloud"),
                                                (Page::Settings, Glyph::Settings, "Definições"),
                                                (Page::Diagnostics, Glyph::Diagnostics, "Diagnóstico"),
                                            ] {
                                                let active = state.active_page == page;
                                                let response = navigation_button(
                                                    sidebar,
                                                    glyph,
                                                    label,
                                                    active,
                                                    compact_navigation,
                                                );
                                                if response.clicked() {
                                                    self.state.lock().unwrap().active_page = page;
                                                    if page == Page::Models {
                                                        refresh_models_async(self.state.clone());
                                                    }
                                                }
                                                sidebar.add_space(4.0);
                                            }
                                            sidebar.with_layout(
                                                egui::Layout::bottom_up(egui::Align::Min),
                                                |sidebar| {
                                                    sidebar.separator();
                                                    sidebar.add_space(8.0);
                                                    let (dot, response) = sidebar.allocate_exact_size(
                                                        egui::vec2(12.0, 12.0),
                                                        egui::Sense::hover(),
                                                    );
                                                    sidebar.painter().circle_filled(
                                                        dot.center(),
                                                        3.0,
                                                        color::GREEN,
                                                    );
                                                    response.on_hover_text(format!(
                                                        "Ícone da bandeja ativo · arranque automático {}",
                                                        if state.startup { "ligado" } else { "desligado" }
                                                    ));
                                                    if !compact_navigation {
                                                        sidebar.add_space(2.0);
                                                        sidebar.label(
                                                            egui::RichText::new("Disponível na bandeja")
                                                                .color(color::MUTED)
                                                                .size(10.0),
                                                        );
                                                        sidebar.label(
                                                            egui::RichText::new(if state.startup {
                                                                "Arranque automático ativo"
                                                            } else {
                                                                "Arranque automático inativo"
                                                            })
                                                            .color(color::MUTED)
                                                            .size(10.0),
                                                        );
                                                    }
                                                },
                                            );
                                        },
                                    );
                                })
                        },
                    );
                    ui.add_space(1.0);
                    ui.allocate_ui_with_layout(
                        egui::vec2(content_width, workspace_size.y),
                        egui::Layout::top_down(egui::Align::Min),
                        |content_slot| {
                            egui::Frame::new()
                                .fill(color::CANVAS)
                                .inner_margin(egui::Margin::same(if compact_navigation {
                                    13
                                } else {
                                    22
                                }))
                                .show(content_slot, |content| {
                                    content.with_layout(
                                        egui::Layout::top_down(egui::Align::Min),
                                        |content| {
                                            egui::ScrollArea::vertical()
                                                .auto_shrink([false, false])
                                                .show(content, |content| match state.active_page {
                                                    Page::Overview => {
                                                        overview(content, &state, &self.state)
                                                    }
                                                    Page::Models => {
                                                        models(content, &state, &self.state)
                                                    }
                                                    Page::Settings => {
                                                        settings(content, &self.state)
                                                    }
                                                    Page::Diagnostics => {
                                                        diagnostics(content, &state, &self.state)
                                                    }
                                                });
                                        },
                                    );
                                })
                        },
                    );
                });
            });
        ctx.request_repaint_after(Duration::from_secs(2));
    }

    fn on_exit(&mut self, _gl: Option<&eframe::glow::Context>) {}
}

impl AppState {
    fn clone_state(&self) -> AppStateSnapshot {
        AppStateSnapshot {
            running: self.running,
            busy: self.busy,
            startup: self.startup,
            active_page: self.active_page,
            selected_model: self.selected_model.clone(),
            status_text: self.status_text.clone(),
            error_text: self.error_text.clone(),
            models: self.models.clone(),
            models_loading: self.models_loading,
        }
    }
}

#[derive(Default)]
struct AppStateSnapshot {
    running: bool,
    busy: bool,
    startup: bool,
    active_page: Page,
    selected_model: String,
    status_text: String,
    error_text: String,
    models: Vec<Model>,
    models_loading: bool,
}

mod color {
    use eframe::egui;

    pub const CANVAS: egui::Color32 = egui::Color32::from_rgb(25, 27, 30);
    pub const SURFACE: egui::Color32 = egui::Color32::from_rgb(31, 34, 38);
    pub const SURFACE_RAISED: egui::Color32 = egui::Color32::from_rgb(39, 42, 47);
    pub const SELECTED: egui::Color32 = egui::Color32::from_rgb(48, 45, 57);
    pub const BORDER: egui::Color32 = egui::Color32::from_rgb(57, 60, 65);
    pub const TEXT: egui::Color32 = egui::Color32::from_rgb(241, 239, 234);
    pub const MUTED: egui::Color32 = egui::Color32::from_rgb(165, 168, 171);
    pub const VIOLET: egui::Color32 = egui::Color32::from_rgb(184, 166, 244);
    pub const VIOLET_DARK: egui::Color32 = egui::Color32::from_rgb(66, 57, 87);
    pub const VIOLET_WASH: egui::Color32 = egui::Color32::from_rgb(48, 43, 60);
    pub const CYAN: egui::Color32 = egui::Color32::from_rgb(133, 190, 194);
    pub const GREEN: egui::Color32 = egui::Color32::from_rgb(132, 194, 157);
    pub const AMBER: egui::Color32 = egui::Color32::from_rgb(218, 174, 112);
    pub const RED: egui::Color32 = egui::Color32::from_rgb(222, 130, 137);
}

#[derive(Clone, Copy)]
enum Glyph {
    Bridge,
    Overview,
    Models,
    Settings,
    Diagnostics,
    Power,
    Globe,
    Server,
    Refresh,
    Folder,
}

fn paint_icon(painter: &egui::Painter, rect: egui::Rect, glyph: Glyph, tint: egui::Color32) {
    use egui::Stroke;

    let c = rect.center();
    let stroke = Stroke::new(1.45_f32, tint);
    let line = |from, to| painter.line_segment([from, to], stroke);
    match glyph {
        Glyph::Bridge => {
            painter.circle_stroke(c + egui::vec2(-4.0, -3.0), 2.2, stroke);
            painter.circle_stroke(c + egui::vec2(4.0, -3.0), 2.2, stroke);
            painter.circle_stroke(c + egui::vec2(0.0, 4.0), 2.2, stroke);
            line(c + egui::vec2(-2.2, -1.5), c + egui::vec2(-0.8, 2.0));
            line(c + egui::vec2(2.2, -1.5), c + egui::vec2(0.8, 2.0));
        }
        Glyph::Overview => {
            painter.circle_stroke(c, 6.0, stroke);
            painter.circle_filled(c + egui::vec2(-2.0, -2.0), 1.4, tint);
            line(c + egui::vec2(0.0, 0.0), c + egui::vec2(3.2, 2.8));
        }
        Glyph::Models => {
            for y in [-4.5, 0.0, 4.5] {
                painter.circle_filled(c + egui::vec2(-5.0, y), 1.0, tint);
                line(c + egui::vec2(-2.0, y), c + egui::vec2(5.5, y));
            }
        }
        Glyph::Settings => {
            for (y, knob_x) in [(-4.5, -2.0), (0.0, 3.0), (4.5, -1.0)] {
                line(c + egui::vec2(-6.0, y), c + egui::vec2(6.0, y));
                painter.circle_filled(c + egui::vec2(knob_x, y), 1.7, color::SURFACE);
                painter.circle_stroke(c + egui::vec2(knob_x, y), 1.7, stroke);
            }
        }
        Glyph::Diagnostics => {
            line(c + egui::vec2(-6.0, 1.0), c + egui::vec2(-3.0, 1.0));
            line(c + egui::vec2(-3.0, 1.0), c + egui::vec2(-1.0, -3.5));
            line(c + egui::vec2(-1.0, -3.5), c + egui::vec2(1.0, 4.0));
            line(c + egui::vec2(1.0, 4.0), c + egui::vec2(3.0, -1.0));
            line(c + egui::vec2(3.0, -1.0), c + egui::vec2(6.0, -1.0));
        }
        Glyph::Power => {
            painter.circle_stroke(c, 5.2, stroke);
            line(c + egui::vec2(0.0, -6.0), c + egui::vec2(0.0, 0.5));
        }
        Glyph::Globe => {
            painter.circle_stroke(c, 5.5, stroke);
            line(c + egui::vec2(-5.0, 0.0), c + egui::vec2(5.0, 0.0));
            painter.circle_stroke(c, 2.5, stroke);
        }
        Glyph::Server => {
            for y in [-3.5, 3.0] {
                painter.rect_stroke(
                    egui::Rect::from_center_size(c + egui::vec2(0.0, y), egui::vec2(11.0, 5.0)),
                    1.0,
                    stroke,
                    egui::StrokeKind::Inside,
                );
                painter.circle_filled(c + egui::vec2(-3.5, y), 0.7, tint);
                line(c + egui::vec2(-1.0, y), c + egui::vec2(4.0, y));
            }
        }
        Glyph::Refresh => {
            painter.circle_stroke(c, 5.0, stroke);
            line(c + egui::vec2(1.0, -5.0), c + egui::vec2(5.5, -5.0));
            line(c + egui::vec2(5.5, -5.0), c + egui::vec2(5.5, -1.5));
        }
        Glyph::Folder => {
            painter.rect_stroke(
                egui::Rect::from_min_max(c + egui::vec2(-6.0, -2.5), c + egui::vec2(6.0, 5.0)),
                1.0,
                stroke,
                egui::StrokeKind::Inside,
            );
            line(c + egui::vec2(-5.0, -2.5), c + egui::vec2(-3.0, -5.0));
            line(c + egui::vec2(-3.0, -5.0), c + egui::vec2(1.0, -5.0));
            line(c + egui::vec2(1.0, -5.0), c + egui::vec2(3.0, -2.5));
        }
    }
}

fn navigation_button(
    ui: &mut egui::Ui,
    glyph: Glyph,
    label: &str,
    active: bool,
    compact: bool,
) -> egui::Response {
    let width = if compact { 42.0 } else { 162.0 };
    let response = ui.add_sized(
        [width, 37.0],
        egui::Button::new(
            egui::RichText::new(label)
                .size(12.0)
                .color(egui::Color32::TRANSPARENT),
        )
        .fill(egui::Color32::TRANSPARENT)
        .stroke(egui::Stroke::NONE)
        .corner_radius(6.0),
    );
    let fill = if active {
        color::SELECTED
    } else if response.hovered() {
        color::SURFACE_RAISED
    } else {
        color::SURFACE
    };
    ui.painter().rect_filled(response.rect, 6.0, fill);
    if response.has_focus() {
        ui.painter().rect_stroke(
            response.rect.shrink(1.0),
            5.0,
            egui::Stroke::new(1.0_f32, color::VIOLET),
            egui::StrokeKind::Inside,
        );
    }
    if active {
        ui.painter().rect_filled(
            egui::Rect::from_min_max(
                response.rect.left_top(),
                egui::pos2(response.rect.left() + 2.0, response.rect.bottom()),
            ),
            1.0,
            color::VIOLET,
        );
    }
    let icon_center = if compact {
        response.rect.center()
    } else {
        egui::pos2(response.rect.left() + 23.0, response.rect.center().y)
    };
    paint_icon(
        ui.painter(),
        egui::Rect::from_center_size(icon_center, egui::vec2(18.0, 18.0)),
        glyph,
        if active { color::VIOLET } else { color::MUTED },
    );
    if !compact {
        ui.painter().text(
            egui::pos2(response.rect.left() + 43.0, response.rect.center().y),
            egui::Align2::LEFT_CENTER,
            label,
            egui::FontId::proportional(12.0),
            if active { color::TEXT } else { color::MUTED },
        );
    }
    response.on_hover_text(label)
}

fn card_frame() -> egui::Frame {
    egui::Frame::new()
        .fill(color::SURFACE)
        .stroke(egui::Stroke::new(1.0_f32, color::BORDER))
        .corner_radius(8.0)
        .inner_margin(15.0)
}

fn page_heading(ui: &mut egui::Ui, title: &str, description: &str) {
    ui.label(egui::RichText::new(title).size(24.0).strong());
    ui.add_space(4.0);
    ui.label(
        egui::RichText::new(description)
            .size(12.0)
            .color(color::MUTED),
    );
    ui.add_space(15.0);
}

fn section_label(ui: &mut egui::Ui, label: &str) {
    ui.label(
        egui::RichText::new(label)
            .size(9.0)
            .strong()
            .color(color::MUTED),
    );
    ui.add_space(7.0);
}

fn status_badge(ui: &mut egui::Ui, running: bool, busy: bool) {
    let (label, accent) = if busy {
        ("A processar", color::CYAN)
    } else if running {
        ("Ligada", color::GREEN)
    } else {
        ("Desligada", color::AMBER)
    };
    egui::Frame::new()
        .fill(color::SURFACE_RAISED)
        .stroke(egui::Stroke::new(1.0_f32, color::BORDER))
        .corner_radius(7.0)
        .inner_margin(egui::Margin::symmetric(10, 5))
        .show(ui, |ui| {
            ui.horizontal(|ui| {
                let (dot, _) = ui.allocate_exact_size(egui::vec2(8.0, 12.0), egui::Sense::hover());
                ui.painter().circle_filled(dot.center(), 3.0, accent);
                ui.label(egui::RichText::new(label).color(color::TEXT).size(11.0));
            });
        });
}

fn error_banner(ui: &mut egui::Ui, error: &str) {
    if error.is_empty() {
        return;
    }
    ui.add_space(12.0);
    egui::Frame::new()
        .fill(egui::Color32::from_rgb(54, 30, 39))
        .stroke(egui::Stroke::new(
            1.0_f32,
            egui::Color32::from_rgb(116, 56, 68),
        ))
        .corner_radius(8.0)
        .inner_margin(12.0)
        .show(ui, |ui| {
            ui.horizontal_top(|ui| {
                ui.label(egui::RichText::new("!").color(color::RED).strong());
                ui.label(egui::RichText::new(error).color(color::TEXT));
            });
        });
}

fn overview(ui: &mut egui::Ui, state: &AppStateSnapshot, app_state: &Arc<Mutex<AppState>>) {
    page_heading(ui, "Visão geral", "A tua ponte local, de relance.");

    card_frame().show(ui, |ui| {
        ui.set_min_height(91.0);
        ui.horizontal(|ui| {
            let (icon, _) = ui.allocate_exact_size(egui::vec2(30.0, 30.0), egui::Sense::hover());
            ui.painter().rect_filled(icon, 7.0, color::VIOLET_WASH);
            paint_icon(
                ui.painter(),
                icon.shrink(6.0),
                Glyph::Power,
                if state.running {
                    color::GREEN
                } else if state.busy {
                    color::CYAN
                } else {
                    color::MUTED
                },
            );
            ui.add_space(5.0);
            ui.vertical(|ui| {
                ui.label(
                    egui::RichText::new(if state.running {
                        "A ponte está ligada"
                    } else if state.busy {
                        "A iniciar a ponte"
                    } else {
                        "A ponte está desligada"
                    })
                    .size(17.0)
                    .strong(),
                );
                ui.label(
                    egui::RichText::new(if state.status_text.is_empty() {
                        "Serviço local pronto para controlo."
                    } else {
                        &state.status_text
                    })
                    .color(color::MUTED)
                    .size(11.0),
                );
            });
            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                let label = if state.busy {
                    "Aguarda…"
                } else if state.running {
                    "Parar ponte"
                } else {
                    "Iniciar ponte"
                };
                let button = ui.add_enabled(
                    !state.busy,
                    egui::Button::new(label)
                        .fill(if state.running {
                            color::SURFACE_RAISED
                        } else {
                            color::VIOLET_DARK
                        })
                        .stroke(egui::Stroke::new(
                            1.0_f32,
                            if state.running {
                                color::BORDER
                            } else {
                                color::VIOLET
                            },
                        ))
                        .corner_radius(6.0)
                        .min_size(egui::vec2(128.0, 34.0)),
                );
                if button.clicked() {
                    if state.running {
                        stop_async(app_state.clone(), Some(ui.ctx().clone()));
                    } else {
                        start_async(app_state.clone(), Some(ui.ctx().clone()));
                    }
                }
            });
        });
    });

    ui.add_space(15.0);
    section_label(ui, "RESUMO DO SERVIÇO");
    ui.columns(3, |columns| {
        metric_tile(
            &mut columns[0],
            Glyph::Globe,
            "ENDPOINT LOCAL",
            BRIDGE_URL,
            "Disponível apenas neste PC",
            color::CYAN,
            true,
        );
        metric_tile(
            &mut columns[1],
            Glyph::Models,
            "MODELOS CLOUD",
            &state.models.len().to_string(),
            if state.models.is_empty() {
                "Consulta os modelos cloud"
            } else {
                "Modelos descobertos"
            },
            color::TEXT,
            false,
        );
        metric_tile(
            &mut columns[2],
            Glyph::Server,
            "ESTADO DO SERVIÇO",
            if state.running {
                "A responder"
            } else if state.busy {
                "A iniciar"
            } else {
                "Inativo"
            },
            if state.running {
                "Ligação local saudável"
            } else {
                "A aguardar início manual"
            },
            if state.running {
                color::GREEN
            } else if state.busy {
                color::CYAN
            } else {
                color::MUTED
            },
            false,
        );
    });
    error_banner(ui, &state.error_text);
}

fn metric_tile(
    ui: &mut egui::Ui,
    glyph: Glyph,
    label: &str,
    value: &str,
    description: &str,
    accent: egui::Color32,
    monospace: bool,
) {
    card_frame().show(ui, |ui| {
        ui.set_min_height(94.0);
        ui.horizontal(|ui| {
            let (icon, _) = ui.allocate_exact_size(egui::vec2(25.0, 25.0), egui::Sense::hover());
            ui.painter().rect_filled(icon, 6.0, color::SURFACE_RAISED);
            paint_icon(ui.painter(), icon.shrink(4.0), glyph, accent);
            ui.add_space(3.0);
            ui.label(
                egui::RichText::new(label)
                    .size(9.0)
                    .strong()
                    .color(color::MUTED),
            );
        });
        ui.add_space(8.0);
        let value = egui::RichText::new(value)
            .size(if monospace { 12.0 } else { 17.0 })
            .strong()
            .color(accent);
        ui.label(if monospace { value.monospace() } else { value });
        ui.add_space(2.0);
        ui.label(
            egui::RichText::new(description)
                .size(10.0)
                .color(color::MUTED),
        );
    });
}

fn models(ui: &mut egui::Ui, state: &AppStateSnapshot, app_state: &Arc<Mutex<AppState>>) {
    ui.horizontal(|ui| {
        ui.vertical(|ui| {
            ui.label(egui::RichText::new("Modelos cloud").size(24.0).strong());
            ui.add_space(4.0);
            ui.label(
                egui::RichText::new("Serviços disponíveis através da ponte local.")
                    .size(12.0)
                    .color(color::MUTED),
            );
        });
        ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
            if ui
                .add_enabled(
                    state.running && !state.models_loading,
                    egui::Button::new(if state.models_loading {
                        "A atualizar…"
                    } else {
                        "Atualizar modelos"
                    })
                    .fill(color::SURFACE_RAISED)
                    .stroke(egui::Stroke::new(1.0_f32, color::BORDER))
                    .corner_radius(6.0)
                    .min_size(egui::vec2(146.0, 35.0)),
                )
                .clicked()
            {
                refresh_models_async(app_state.clone());
            }
        });
    });
    ui.add_space(12.0);
    error_banner(ui, &state.error_text);

    let list_width = (ui.available_width() * 0.34).clamp(228.0, 288.0);
    ui.horizontal_top(|ui| {
        card_frame().show(ui, |ui| {
            ui.set_width(list_width);
            ui.set_min_height(310.0);
            ui.label(
                egui::RichText::new("MODELOS DISPONÍVEIS")
                    .size(9.0)
                    .strong()
                    .color(color::MUTED),
            );
            ui.add_space(8.0);
            if state.models_loading {
                ui.label(
                    egui::RichText::new("A carregar modelos…")
                        .color(color::MUTED)
                        .size(12.0),
                );
            } else if !state.running {
                ui.label(
                    egui::RichText::new("Liga a ponte para consultar a lista.")
                        .color(color::MUTED)
                        .size(12.0),
                );
            } else if state.models.is_empty() {
                ui.label(
                    egui::RichText::new("A ponte ainda não devolveu modelos.")
                        .color(color::MUTED)
                        .size(12.0),
                );
            } else {
                for model in &state.models {
                    let selected = state.selected_model == model.id;
                    let response = ui.add_sized(
                        [list_width - 32.0, 56.0],
                        egui::Button::new(
                            egui::RichText::new(format!("{}\n{}", model.provider, model.id))
                                .size(11.0)
                                .color(if selected { color::TEXT } else { color::MUTED }),
                        )
                        .fill(if selected {
                            color::SELECTED
                        } else {
                            color::SURFACE
                        })
                        .stroke(if selected {
                            egui::Stroke::new(1.0_f32, color::BORDER)
                        } else {
                            egui::Stroke::NONE
                        })
                        .corner_radius(6.0),
                    );
                    if response.clicked() {
                        app_state.lock().unwrap().selected_model = model.id.clone();
                    }
                    ui.add_space(5.0);
                }
            }
        });
        ui.add_space(14.0);
        card_frame().show(ui, |ui| {
            ui.set_min_height(310.0);
            let selected = state
                .models
                .iter()
                .find(|model| model.id == state.selected_model)
                .or_else(|| state.models.first());
            if let Some(model) = selected {
                ui.label(
                    egui::RichText::new("DETALHES DO MODELO")
                        .size(10.0)
                        .strong()
                        .color(color::MUTED),
                );
                ui.add_space(15.0);
                ui.label(
                    egui::RichText::new(&model.provider)
                        .color(color::VIOLET)
                        .size(13.0),
                );
                ui.add_space(5.0);
                ui.label(egui::RichText::new(&model.id).strong().size(20.0));
                ui.add_space(14.0);
                ui.separator();
                ui.add_space(12.0);
                detail_row(ui, "Estado", "Disponível pela ponte", color::GREEN);
                detail_row(ui, "Fornecedor", &model.provider, color::TEXT);
                detail_row(ui, "Identificador", &model.id, color::CYAN);
                detail_row(ui, "Endpoint", "/v1/models", color::MUTED);
            } else {
                ui.label(
                    egui::RichText::new(if state.models_loading {
                        "A obter informação dos modelos"
                    } else if !state.running {
                        "A ponte está desligada"
                    } else {
                        "Nenhum modelo selecionado"
                    })
                    .size(18.0)
                    .strong(),
                );
                ui.add_space(8.0);
                ui.label(
                    egui::RichText::new(if state.models_loading {
                        "A lista será apresentada assim que o serviço responder."
                    } else {
                        "Inicia a ponte ou atualiza a lista para ver os detalhes."
                    })
                    .color(color::MUTED),
                );
            }
        });
    });
}

fn detail_row(ui: &mut egui::Ui, label: &str, value: &str, value_color: egui::Color32) {
    ui.horizontal(|ui| {
        ui.set_min_height(30.0);
        ui.label(egui::RichText::new(label).color(color::MUTED).size(12.0));
        ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
            ui.label(
                egui::RichText::new(value)
                    .color(value_color)
                    .size(12.0)
                    .monospace(),
            );
        });
    });
}

fn settings(ui: &mut egui::Ui, state: &Arc<Mutex<AppState>>) {
    page_heading(
        ui,
        "Definições",
        "Arranque, comportamento da janela e ligações úteis.",
    );

    section_label(ui, "PREFERÊNCIAS");
    card_frame().show(ui, |ui| {
        let startup = state.lock().unwrap().startup;
        setting_row(
            ui,
            "Iniciar com o Windows",
            "Abre a aplicação e inicia a ponte quando iniciares sessão.",
            Some(if startup {
                "Ativo para este utilizador"
            } else {
                "Desativado"
            }),
            color::MUTED,
            |ui| {
                let mut checked = startup;
                if ui.checkbox(&mut checked, "Ativar").changed() {
                    match set_startup_enabled(checked) {
                        Ok(()) => state.lock().unwrap().startup = checked,
                        Err(error) => state.lock().unwrap().error_text = error,
                    }
                    ui.ctx().request_repaint();
                }
            },
        );
        ui.separator();
        setting_row(
            ui,
            "Fechar para a bandeja",
            "Fechar esta janela apenas a oculta. A ponte continua ligada até escolheres «Sair e parar» no menu da bandeja.",
            Some("Comportamento sempre ativo"),
            color::MUTED,
            |ui| {
                ui.label(
                    egui::RichText::new("●  Ativo")
                        .color(color::GREEN)
                        .size(11.0),
                );
            },
        );
        ui.separator();
        setting_row(
            ui,
            "Neuria Chat",
            "Abre a interface para conversar com os teus modelos cloud.",
            Some(WEBSITE_URL),
            color::CYAN,
            |ui| {
                if ui
                    .button(
                        egui::RichText::new("Abrir site")
                            .size(11.0)
                            .color(color::TEXT),
                    )
                    .clicked()
                {
                    let _ = open::that(WEBSITE_URL);
                }
            },
        );
        ui.separator();
        setting_row(
            ui,
            "Endpoint local",
            "A ponte expõe uma API compatível com modelos no teu computador.",
            Some(BRIDGE_URL),
            color::CYAN,
            |ui| {
                ui.label(
                    egui::RichText::new("Apenas neste PC")
                        .color(color::MUTED)
                        .size(10.0),
                );
            },
        );
    });
    let error = state.lock().unwrap().error_text.clone();
    error_banner(ui, &error);
}

fn setting_row(
    ui: &mut egui::Ui,
    title: &str,
    description: &str,
    detail: Option<&str>,
    detail_color: egui::Color32,
    trailing: impl FnOnce(&mut egui::Ui),
) {
    ui.horizontal(|ui| {
        let description_width = (ui.available_width() - 150.0).max(150.0);
        ui.allocate_ui_with_layout(
            egui::vec2(description_width, 62.0),
            egui::Layout::top_down(egui::Align::Min),
            |ui| {
                ui.label(egui::RichText::new(title).strong().size(13.0));
                ui.label(
                    egui::RichText::new(description)
                        .color(color::MUTED)
                        .size(11.0),
                );
                if let Some(detail) = detail {
                    ui.label(
                        egui::RichText::new(detail)
                            .color(detail_color)
                            .size(10.0)
                            .monospace(),
                    );
                }
            },
        );
        ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), trailing);
    });
}

fn diagnostics(ui: &mut egui::Ui, state: &AppStateSnapshot, app_state: &Arc<Mutex<AppState>>) {
    let repaint = ui.ctx().clone();
    page_heading(
        ui,
        "Diagnóstico",
        "Verifica a ligação, o pacote local e os registos mais recentes.",
    );

    section_label(ui, "ESTADO DO SERVIÇO");
    card_frame().show(ui, |ui| {
        diagnostic_status_row(
            ui,
            Glyph::Globe,
            "Ligação local",
            BRIDGE_URL,
            if state.running {
                "A responder"
            } else if state.busy {
                "A verificar"
            } else {
                "Sem resposta"
            },
            if state.running {
                color::GREEN
            } else if state.busy {
                color::CYAN
            } else {
                color::AMBER
            },
        );
        ui.separator();
        let directory = bridge_directory();
        let package_ready = directory
            .join("server")
            .join("cloud-server-download.mjs")
            .is_file();
        let runtime_ready = directory.join("node.exe").is_file();
        diagnostic_status_row(
            ui,
            Glyph::Server,
            "Pacote e runtime",
            &directory.display().to_string(),
            if package_ready && runtime_ready {
                "Instalado"
            } else {
                "Será preparado ao iniciar"
            },
            if package_ready && runtime_ready {
                color::GREEN
            } else {
                color::MUTED
            },
        );
    });

    ui.add_space(13.0);
    section_label(ui, "AÇÕES");
    card_frame().show(ui, |ui| {
        diagnostic_action_row(
            ui,
            Glyph::Refresh,
            "Verificar ligação",
            "Consulta a disponibilidade do serviço local agora.",
            "Verificar agora",
            || refresh_async(app_state.clone(), Some(repaint.clone())),
        );
        ui.separator();
        diagnostic_action_row(
            ui,
            Glyph::Folder,
            "Abrir registos",
            "Ver os ficheiros de saída e erros da ponte no Explorador.",
            "Abrir pasta",
            || {
                let directory = bridge_directory().join("run");
                let _ = fs::create_dir_all(&directory);
                let _ = open::that(directory);
            },
        );
    });

    ui.add_space(13.0);
    section_label(ui, "ATIVIDADE RECENTE");
    card_frame().show(ui, |ui| {
        ui.horizontal(|ui| {
            ui.label(egui::RichText::new("Registos da ponte").strong());
            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                ui.label(
                    egui::RichText::new("Últimos 8 KB por ficheiro")
                        .color(color::MUTED)
                        .size(10.0),
                );
            });
        });
        ui.add_space(9.0);
        let logs = read_log_preview();
        egui::Frame::new()
            .fill(color::CANVAS)
            .stroke(egui::Stroke::new(1.0_f32, color::BORDER))
            .corner_radius(6.0)
            .inner_margin(10.0)
            .show(ui, |ui| {
                egui::ScrollArea::vertical()
                    .max_height(175.0)
                    .auto_shrink([false, false])
                    .show(ui, |ui| {
                        ui.set_min_width(ui.available_width());
                        ui.add(
                            egui::Label::new(
                                egui::RichText::new(logs)
                                    .monospace()
                                    .color(color::MUTED)
                                    .size(10.0),
                            )
                            .wrap(),
                        );
                    });
            });
    });
    error_banner(ui, &state.error_text);
}

fn diagnostic_status_row(
    ui: &mut egui::Ui,
    glyph: Glyph,
    title: &str,
    detail: &str,
    status: &str,
    status_color: egui::Color32,
) {
    ui.horizontal(|ui| {
        let detail_width = (ui.available_width() - 136.0).max(180.0);
        let (icon, _) = ui.allocate_exact_size(egui::vec2(28.0, 34.0), egui::Sense::hover());
        ui.painter().rect_filled(icon, 6.0, color::SURFACE_RAISED);
        paint_icon(ui.painter(), icon.shrink(5.0), glyph, status_color);
        ui.allocate_ui_with_layout(
            egui::vec2(detail_width, 44.0),
            egui::Layout::top_down(egui::Align::Min),
            |ui| {
                ui.label(egui::RichText::new(title).strong().size(12.0));
                ui.label(
                    egui::RichText::new(detail)
                        .color(color::MUTED)
                        .size(10.0)
                        .monospace(),
                );
            },
        );
        ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
            ui.label(egui::RichText::new(status).color(status_color).size(11.0));
        });
    });
}

fn diagnostic_action_row(
    ui: &mut egui::Ui,
    glyph: Glyph,
    title: &str,
    description: &str,
    action: &str,
    on_click: impl FnOnce(),
) {
    ui.horizontal(|ui| {
        let detail_width = (ui.available_width() - 150.0).max(180.0);
        let (icon, _) = ui.allocate_exact_size(egui::vec2(28.0, 34.0), egui::Sense::hover());
        ui.painter().rect_filled(icon, 6.0, color::SURFACE_RAISED);
        paint_icon(ui.painter(), icon.shrink(5.0), glyph, color::VIOLET);
        ui.allocate_ui_with_layout(
            egui::vec2(detail_width, 46.0),
            egui::Layout::top_down(egui::Align::Min),
            |ui| {
                ui.label(egui::RichText::new(title).strong().size(12.0));
                ui.label(
                    egui::RichText::new(description)
                        .color(color::MUTED)
                        .size(10.0),
                );
            },
        );
        ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
            if ui
                .button(egui::RichText::new(action).color(color::TEXT).size(10.0))
                .clicked()
            {
                on_click();
            }
        });
    });
    ui.add_space(8.0);
}

fn read_log_preview() -> String {
    use std::io::{Read, Seek, SeekFrom};

    let directory = bridge_directory().join("run");
    let mut sections = Vec::new();
    for (name, path) in [
        ("bridge.log", directory.join("bridge.log")),
        ("bridge-error.log", directory.join("bridge-error.log")),
    ] {
        let mut file = match fs::File::open(path) {
            Ok(file) => file,
            Err(_) => continue,
        };
        let length = file.metadata().map(|metadata| metadata.len()).unwrap_or(0);
        let start = length.saturating_sub(8 * 1024);
        if file.seek(SeekFrom::Start(start)).is_err() {
            continue;
        }
        let mut bytes = Vec::new();
        if file.read_to_end(&mut bytes).is_err() {
            continue;
        }
        let body = String::from_utf8_lossy(&bytes);
        sections.push(format!("── {name} ──\n{body}"));
    }
    if sections.is_empty() {
        "Ainda não existem registos da ponte. Inicia o serviço para criar os ficheiros de atividade."
            .into()
    } else {
        sections.join("\n\n")
    }
}

fn bridge_directory() -> PathBuf {
    env::var_os("LOCALAPPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(env::temp_dir)
        .join("Neuria")
        .join("CloudBridge")
}

fn extract_bridge_package() -> Result<(), String> {
    let directory = bridge_directory();
    fs::create_dir_all(&directory)
        .map_err(|error| format!("Não foi possível criar a pasta da ponte: {error}"))?;
    if EMBEDDED_PACKAGE.len() >= 22 {
        let mut archive = zip::ZipArchive::new(std::io::Cursor::new(EMBEDDED_PACKAGE))
            .map_err(|error| format!("Pacote da ponte inválido: {error}"))?;
        if archive.len() > 0 {
            archive
                .extract(&directory)
                .map_err(|error| format!("Não foi possível extrair a ponte: {error}"))?;
            return Ok(());
        }
    }

    Err(
        "O pacote da ponte não está incluído nesta aplicação. Reinstala Neuria-Bridge-Rust.exe."
            .into(),
    )
}

fn run_powershell(script: &Path, working_directory: &Path) -> Result<String, String> {
    if !script.exists() {
        return Err(format!(
            "Não foi encontrado o script da ponte: {}",
            script.display()
        ));
    }
    let system = env::var_os("SystemRoot")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from(r"C:\Windows"));
    let powershell = system.join(r"System32\WindowsPowerShell\v1.0\powershell.exe");
    let output = Command::new(powershell)
        .arg("-NoProfile")
        .arg("-NonInteractive")
        .arg("-ExecutionPolicy")
        .arg("Bypass")
        .arg("-File")
        .arg(script)
        .current_dir(working_directory)
        .stdin(Stdio::null())
        .output()
        .map_err(|error| format!("Não foi possível iniciar o PowerShell: {error}"))?;
    let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
    let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
    if !output.status.success() {
        let details = [stdout, stderr]
            .into_iter()
            .filter(|value| !value.is_empty())
            .collect::<Vec<_>>()
            .join("\n");
        return Err(if details.is_empty() {
            format!(
                "O script da ponte terminou com o código {:?}.",
                output.status.code()
            )
        } else {
            details
        });
    }
    Ok([stdout, stderr]
        .into_iter()
        .filter(|value| !value.is_empty())
        .collect::<Vec<_>>()
        .join("\n"))
}

fn is_bridge_healthy() -> bool {
    reqwest::blocking::Client::builder()
        .timeout(Duration::from_secs(2))
        .build()
        .ok()
        .and_then(|client| client.get(format!("{BRIDGE_URL}/health")).send().ok())
        .and_then(|response| response.json::<serde_json::Value>().ok())
        .and_then(|body| {
            body.get("status")
                .and_then(|status| status.as_str())
                .map(|status| status == "ok")
        })
        .unwrap_or(false)
}

fn start_bridge() -> Result<String, String> {
    if is_bridge_healthy() {
        return Ok("Ponte ativa e pronta para ligação.".into());
    }
    extract_bridge_package()?;
    let directory = bridge_directory();
    let script = directory.join("Start-Neuria-Bridge.ps1");
    let start_output = run_powershell(&script, &directory)?;
    let started = Instant::now();
    while started.elapsed() < Duration::from_secs(30) {
        if is_bridge_healthy() {
            return Ok(format!("Ponte ativa em {BRIDGE_URL}."));
        }
        thread::sleep(Duration::from_millis(500));
    }
    let error_log = directory.join("run").join("bridge-error.log");
    let log_details = fs::read_to_string(error_log).unwrap_or_else(|_| start_output.clone());
    Err(format!(
        "A ponte não respondeu em {BRIDGE_URL} após 30 segundos.\n{log_details}"
    ))
}

fn stop_bridge() -> Result<String, String> {
    extract_bridge_package()?;
    let directory = bridge_directory();
    let script = directory.join("Stop-Neuria-Bridge.ps1");
    let output = run_powershell(&script, &directory)?;
    if output.contains("NEURIA_BRIDGE_NOT_RUNNING") {
        return Ok("A ponte já estava parada.".into());
    }
    if !output.contains("NEURIA_BRIDGE_STOPPED") {
        return Err(if output.trim().is_empty() {
            "Não foi possível determinar o estado da ponte.".into()
        } else {
            output
        });
    }
    let deadline = Instant::now() + Duration::from_secs(10);
    while Instant::now() < deadline {
        if !is_bridge_healthy() {
            return Ok("Ponte parada.".into());
        }
        thread::sleep(Duration::from_millis(500));
    }
    Err(format!(
        "A ponte continua a responder em {BRIDGE_URL} após o pedido para parar."
    ))
}

fn load_models() -> Result<Vec<Model>, String> {
    if !is_bridge_healthy() {
        return Err("Liga a ponte para consultar os modelos.".into());
    }
    let body: serde_json::Value = reqwest::blocking::get(format!("{BRIDGE_URL}/v1/models"))
        .map_err(|error| format!("Não foi possível consultar os modelos: {error}"))?
        .json()
        .map_err(|error| format!("Resposta de modelos inválida: {error}"))?;
    parse_models(&body)
        .ok_or_else(|| "A resposta da ponte não contém uma lista de modelos válida.".into())
}

fn parse_models(body: &serde_json::Value) -> Option<Vec<Model>> {
    body.get("data")?.as_array().map(|items| {
        items
            .iter()
            .filter_map(|item| {
                let id = item.get("id")?.as_str()?.to_string();
                let provider = item
                    .get("meta")
                    .and_then(|meta| meta.get("provider"))
                    .and_then(|provider| provider.as_str())
                    .unwrap_or("Cloud")
                    .to_string();
                Some(Model { id, provider })
            })
            .collect()
    })
}

fn set_startup_enabled(enabled: bool) -> Result<(), String> {
    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    let preferences = hkcu
        .create_subkey(r"Software\Neuria\CloudBridgeRust")
        .map_err(|error| format!("Não foi possível abrir as definições de arranque: {error}"))?
        .0;
    preferences
        .set_value("StartWithWindows", &u32::from(enabled))
        .map_err(|error| format!("Não foi possível guardar a preferência: {error}"))?;
    let startup = hkcu
        .create_subkey(r"Software\Microsoft\Windows\CurrentVersion\Run")
        .map_err(|error| format!("Não foi possível atualizar o arranque do Windows: {error}"))?
        .0;
    if enabled {
        let executable = env::current_exe()
            .map_err(|error| format!("Não foi possível determinar o executável: {error}"))?;
        startup
            .set_value(
                "NeuriaBridgeRust",
                &format!("\"{}\" --background", executable.display()),
            )
            .map_err(|error| format!("Não foi possível ativar o arranque: {error}"))?;
    } else {
        startup
            .delete_value("NeuriaBridgeRust")
            .map_err(|error| format!("Não foi possível desativar o arranque: {error}"))?;
    }
    Ok(())
}

fn ensure_default_startup() -> bool {
    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    let preferences = hkcu.create_subkey(r"Software\Neuria\CloudBridgeRust").ok();
    if let Some((key, _)) = preferences {
        if let Ok(value) = key.get_value::<u32, _>("StartWithWindows") {
            let enabled = value != 0;
            if enabled {
                let _ = set_startup_enabled(true);
            } else {
                let _ = set_startup_enabled(false);
            }
            return enabled;
        }
    }
    let _ = set_startup_enabled(true);
    true
}

fn start_async(state: Arc<Mutex<AppState>>, repaint: Option<egui::Context>) {
    let mut state_guard = state.lock().unwrap();
    if state_guard.busy {
        return;
    }
    state_guard.busy = true;
    state_guard.status_text = "A iniciar a ponte...".into();
    state_guard.error_text.clear();
    drop(state_guard);
    if let Some(ctx) = repaint.as_ref() {
        ctx.request_repaint();
    }
    let state_thread = state.clone();
    thread::spawn(move || {
        let result = start_bridge();
        let mut guard = state_thread.lock().unwrap();
        guard.busy = false;
        match result {
            Ok(message) => {
                guard.status_text = message;
                guard.running = is_bridge_healthy();
            }
            Err(error) => {
                guard.error_text = error.clone();
                guard.status_text = error;
            }
        }
        drop(guard);
        if let Some(ctx) = repaint {
            ctx.request_repaint();
        }
    });
}

fn stop_async(state: Arc<Mutex<AppState>>, repaint: Option<egui::Context>) {
    let mut state_guard = state.lock().unwrap();
    if state_guard.busy {
        return;
    }
    state_guard.busy = true;
    state_guard.status_text = "A parar a ponte...".into();
    state_guard.error_text.clear();
    drop(state_guard);
    if let Some(ctx) = repaint.as_ref() {
        ctx.request_repaint();
    }
    let state_thread = state.clone();
    thread::spawn(move || {
        let result = stop_bridge();
        let mut guard = state_thread.lock().unwrap();
        guard.busy = false;
        match result {
            Ok(message) => {
                guard.status_text = message;
                guard.running = is_bridge_healthy();
            }
            Err(error) => {
                guard.error_text = error.clone();
                guard.status_text = error;
            }
        }
        drop(guard);
        if let Some(ctx) = repaint {
            ctx.request_repaint();
        }
    });
}

fn refresh_async(state: Arc<Mutex<AppState>>, repaint: Option<egui::Context>) {
    let state_thread = state.clone();
    thread::spawn(move || {
        let running = is_bridge_healthy();
        let mut guard = state_thread.lock().unwrap();
        guard.running = running;
        guard.status_text = if running {
            "Ponte ligada.".into()
        } else {
            "Ponte desligada.".into()
        };
        drop(guard);
        if let Some(ctx) = repaint {
            ctx.request_repaint();
        }
    });
}

fn refresh_models_async(state: Arc<Mutex<AppState>>) {
    let mut guard = state.lock().unwrap();
    if guard.models_loading {
        return;
    }
    guard.models_loading = true;
    drop(guard);
    let state_thread = state.clone();
    thread::spawn(move || {
        let result = load_models();
        let mut guard = state_thread.lock().unwrap();
        guard.models_loading = false;
        match result {
            Ok(models) => {
                if !models.iter().any(|model| model.id == guard.selected_model) {
                    guard.selected_model = models
                        .first()
                        .map(|model| model.id.clone())
                        .unwrap_or_default();
                }
                guard.models = models;
                guard.error_text.clear();
            }
            Err(error) => guard.error_text = error,
        }
    });
}

fn exit_and_stop(ctx: &egui::Context) {
    EXIT_REQUESTED.store(true, Ordering::SeqCst);
    ctx.send_viewport_cmd(egui::ViewportCommand::Close);
    let _ = stop_bridge();
}

fn build_tray(
    state: &AppStateSnapshot,
) -> Result<(tray_icon::TrayIcon, Menu, TrayMenuItems), String> {
    let menu = Menu::new();
    let open_app = MenuItem::with_id("open_app", "Abrir aplicação", true, None);
    let open_site = MenuItem::with_id("open_site", "Abrir Neuria Chat", true, None);
    let status = MenuItem::with_id("status", "Estado da ponte", false, None);
    let start = MenuItem::with_id("start", "Iniciar ponte", true, None);
    let stop = MenuItem::with_id("stop", "Parar ponte", true, None);
    let startup = MenuItem::with_id("startup", "Arranque com Windows", true, None);
    let tray_items = TrayMenuItems {
        status: status.clone(),
        start: start.clone(),
        stop: stop.clone(),
        startup: startup.clone(),
    };
    tray_items.sync(state);
    let exit = MenuItem::with_id("exit", "Sair e parar", true, None);
    menu.append_items(&[
        &open_app,
        &open_site,
        &PredefinedMenuItem::separator(),
        &status,
        &start,
        &stop,
        &startup,
        &exit,
    ])
    .map_err(|error| format!("Não foi possível criar o menu da bandeja: {error}"))?;
    let icon = Icon::from_rgba(vec![124, 58, 237, 255].repeat(256), 16, 16)
        .map_err(|error| format!("Não foi possível criar o ícone da bandeja: {error}"))?;
    let tray = TrayIconBuilder::new()
        .with_menu(Box::new(menu.clone()))
        .with_tooltip("Neuria Bridge")
        .with_icon(icon)
        .build()
        .map_err(|error| format!("Não foi possível criar o ícone da bandeja: {error}"))?;
    Ok((tray, menu, tray_items))
}

fn acquire_instance_lock() -> Result<HANDLE, String> {
    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn CreateMutexW(
            attributes: *const std::ffi::c_void,
            initial_owner: i32,
            name: PCWSTR,
        ) -> isize;
        fn OpenMutexW(desired_access: u32, inherit_handle: i32, name: PCWSTR) -> isize;
    }
    unsafe {
        let existing = OpenMutexW(0x00100000, 0, MUTEX_NAME);
        if existing != 0 {
            if let Ok(event) = OpenEventW(
                EVENT_MODIFY_STATE | SYNCHRONIZATION_ACCESS_RIGHTS(0x00100000),
                false,
                ACTIVATION_EVENT_NAME,
            ) {
                let _ = SetEvent(event);
                let _ = CloseHandle(event);
            }
            let _ = CloseHandle(HANDLE(existing as *mut std::ffi::c_void));
            return Err("Outra instância da Neuria Bridge já está em execução.".into());
        }
        let mutex = CreateMutexW(std::ptr::null(), 1, MUTEX_NAME);
        if mutex == 0 {
            return Err("Não foi possível criar o mutex da aplicação.".into());
        }
        Ok(HANDLE(mutex as *mut std::ffi::c_void))
    }
}

fn create_activation_event() -> Result<HANDLE, String> {
    unsafe {
        CreateEventW(None, false, false, ACTIVATION_EVENT_NAME)
            .map_err(|error| format!("Não foi possível criar o evento de ativação: {error}"))
    }
}

fn main() -> eframe::Result {
    let args: Vec<OsString> = env::args_os().skip(1).collect();
    let start_hidden = args.iter().any(|arg| arg == "--background");

    let _instance_mutex = match acquire_instance_lock() {
        Ok(handle) => handle,
        Err(error) => {
            eprintln!("{error}");
            return Ok(());
        }
    };
    let activation_event = create_activation_event();

    let (activation_tx, activation_rx) = mpsc::channel();
    let state = Arc::new(Mutex::new(AppState {
        startup: ensure_default_startup(),
        running: is_bridge_healthy(),
        status_text: if is_bridge_healthy() {
            "Ponte ligada.".into()
        } else {
            "Ponte desligada.".into()
        },
        active_page: Page::Overview,
        ..Default::default()
    }));

    let initial_tray_state = state.lock().unwrap().clone_state();
    let (tray_icon, tray_menu, tray_items) = match build_tray(&initial_tray_state) {
        Ok(tray) => tray,
        Err(error) => {
            eprintln!("{error}");
            return Ok(());
        }
    };
    let _tray = (tray_icon, tray_menu);

    if !start_hidden {
        let _ = refresh_async(state.clone(), None);
    } else {
        start_async(state.clone(), None);
    }

    let options = eframe::NativeOptions {
        viewport: egui::ViewportBuilder::default()
            .with_inner_size([1180.0, 790.0])
            .with_min_inner_size([820.0, 600.0])
            .with_visible(!start_hidden)
            .with_title("Neuria Bridge Rust"),
        ..Default::default()
    };
    let app_state = state.clone();
    let app_activation_rx = activation_rx;
    let app_activation_tx = activation_tx;
    eframe::run_native(
        "Neuria Bridge Rust",
        options,
        Box::new(move |cc| {
            if let Ok(event) = activation_event {
                let event_value = event.0 as isize;
                let activation_context = cc.egui_ctx.clone();
                thread::spawn(move || loop {
                    unsafe {
                        #[link(name = "kernel32")]
                        unsafe extern "system" {
                            fn WaitForSingleObject(handle: isize, milliseconds: u32) -> u32;
                        }
                        if WaitForSingleObject(event_value, 250) == 0 {
                            let _ = app_activation_tx.send(AppCommand::Activate);
                            activation_context.request_repaint();
                        }
                    }
                });
            }

            let mut style = (*cc.egui_ctx.style()).clone();
            style.visuals = egui::Visuals::dark();
            style.visuals.window_fill = color::SURFACE;
            style.visuals.panel_fill = color::CANVAS;
            style.visuals.extreme_bg_color = color::CANVAS;
            style.visuals.widgets.noninteractive.bg_fill = color::SURFACE;
            style.visuals.widgets.noninteractive.fg_stroke.color = color::TEXT;
            style.visuals.widgets.inactive.bg_fill = color::SURFACE_RAISED;
            style.visuals.widgets.inactive.fg_stroke.color = color::TEXT;
            style.visuals.widgets.hovered.bg_fill = color::SELECTED;
            style.visuals.widgets.hovered.fg_stroke.color = color::TEXT;
            style.visuals.widgets.active.bg_fill = color::VIOLET_DARK;
            style.visuals.widgets.active.fg_stroke.color = color::TEXT;
            style.spacing.item_spacing = egui::vec2(8.0, 8.0);
            cc.egui_ctx.set_style(style);
            Ok(Box::new(BridgeApp {
                state: app_state,
                activation_rx: app_activation_rx,
                tray_items,
            }))
        }),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parse_models_accepts_the_bridge_contract() {
        let body = serde_json::json!({
            "data": [
                {"id":"cloud/gemini-web","meta":{"provider":"Gemini"}},
                {"id":"cloud/chatgpt-web","meta":{"provider":"ChatGPT"}}
            ]
        });
        let models = parse_models(&body).unwrap();
        assert_eq!(models.len(), 2);
        assert_eq!(models[0].id, "cloud/gemini-web");
        assert_eq!(models[1].provider, "ChatGPT");
    }

    #[test]
    fn parse_models_rejects_missing_data() {
        assert!(parse_models(&serde_json::json!({"object":"list"})).is_none());
    }

    #[test]
    fn bridge_urls_are_fixed_to_the_existing_contract() {
        assert_eq!(BRIDGE_URL, "http://127.0.0.1:5174");
        assert_eq!(WEBSITE_URL, "https://devilwolfpt.github.io/Neuria-chat/");
    }

    #[test]
    fn startup_value_maps_to_boolean() {
        assert_eq!(u32::from(true), 1);
        assert_eq!(u32::from(false), 0);
    }

    #[test]
    fn tray_actions_follow_live_bridge_and_startup_state() {
        let stopped = tray_menu_state(&AppStateSnapshot::default());
        assert_eq!(stopped.status, "Estado da ponte: Desligada");
        assert_eq!(stopped.start_text, "Iniciar ponte");
        assert!(stopped.start_enabled);
        assert!(!stopped.stop_enabled);
        assert_eq!(stopped.startup_text, "Arranque com Windows: desligado");

        let running = tray_menu_state(&AppStateSnapshot {
            running: true,
            startup: true,
            ..Default::default()
        });
        assert_eq!(running.status, "Estado da ponte: Ligada");
        assert_eq!(running.start_text, "Ponte ligada");
        assert!(!running.start_enabled);
        assert!(running.stop_enabled);
        assert_eq!(running.startup_text, "Arranque com Windows: ativo");

        let starting = tray_menu_state(&AppStateSnapshot {
            busy: true,
            status_text: "A iniciar a ponte...".into(),
            ..Default::default()
        });
        assert_eq!(starting.status, "Estado da ponte: A iniciar a ponte...");
        assert_eq!(starting.start_text, "A iniciar ponte…");
        assert!(!starting.start_enabled);
        assert!(!starting.stop_enabled);
    }
}
