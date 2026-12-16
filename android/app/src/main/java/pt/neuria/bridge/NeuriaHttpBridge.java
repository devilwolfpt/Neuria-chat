package pt.neuria.bridge;

import android.content.SharedPreferences;
import android.util.Log;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class NeuriaHttpBridge {
	private static final String TAG = "NeuriaBridge";
	private static final int PORT = 5174;
	private final SharedPreferences prefs;
	private final ExecutorService executor = Executors.newCachedThreadPool();
	private volatile ServerSocket server;
	private volatile boolean running;

	public NeuriaHttpBridge(SharedPreferences prefs) {
		this.prefs = prefs;
	}

	public void start() {
		if (running) return;
		running = true;
		executor.execute(() -> {
			try {
				server = new ServerSocket(PORT, 50, InetAddress.getByName("0.0.0.0"));
				Log.i(TAG, "Listening on :" + PORT);
				while (running) {
					Socket socket = server.accept();
					executor.execute(() -> handle(socket));
				}
			} catch (Exception error) {
				if (running) Log.e(TAG, "Bridge server error", error);
			}
		});
	}

	public void stop() {
		running = false;
		try {
			if (server != null) server.close();
		} catch (Exception ignored) {}
		executor.shutdownNow();
	}

	private void handle(Socket socket) {
		try (socket;
			 InputStream input = socket.getInputStream();
			 OutputStream output = socket.getOutputStream()) {
			BufferedReader reader = new BufferedReader(new InputStreamReader(input, StandardCharsets.UTF_8));
			String requestLine = reader.readLine();
			if (requestLine == null || requestLine.isEmpty()) return;
			String[] parts = requestLine.split(" ");
			if (parts.length < 2) {
				send(output, 400, "application/json", "{\"error\":{\"message\":\"Pedido inválido.\"}}");
				return;
			}
			String method = parts[0];
			String path = parts[1];
			int question = path.indexOf('?');
			String pathname = question >= 0 ? path.substring(0, question) : path;
			String query = question >= 0 ? path.substring(question + 1) : "";

			Map<String, String> headers = new LinkedHashMap<>();
			String line;
			while ((line = reader.readLine()) != null && !line.isEmpty()) {
				int colon = line.indexOf(':');
				if (colon > 0) headers.put(line.substring(0, colon).trim().toLowerCase(), line.substring(colon + 1).trim());
			}

			if ("OPTIONS".equals(method)) {
				send(output, 204, "text/plain", "");
				return;
			}

			String body = "";
			if (("POST".equals(method) || "PUT".equals(method)) && headers.containsKey("content-length")) {
				try {
					int length = Integer.parseInt(headers.get("content-length"));
					char[] chars = new char[length];
					int offset = 0;
					while (offset < length) {
						int count = reader.read(chars, offset, length - offset);
						if (count < 0) break;
						offset += count;
					}
					body = new String(chars, 0, offset);
				} catch (Exception error) {
					body = "";
				}
			}

			if ("GET".equals(method) && ("/health".equals(pathname) || "/healthz".equals(pathname))) {
				send(output, 200, "application/json", "{\"status\":\"ok\",\"name\":\"Neuria Android Bridge\",\"api\":\"neuria-openai-compatible-v1\"}");
				return;
			}
			if ("GET".equals(method) && ("/api/bridge/status".equals(pathname)
				|| "/api/neuria/status".equals(pathname)
				|| "/api/office/status".equals(pathname)
				|| "/api/areaway/status".equals(pathname))) {
				JSONObject result = statusJson();
				send(output, 200, "application/json", result.toString());
				return;
			}
			if ("GET".equals(method) && ("/v1/models".equals(pathname) || "/models".equals(pathname)
				|| "/api/neuria/models".equals(pathname)
				|| "/api/office/models".equals(pathname)
				|| "/api/areaway/models".equals(pathname))) {
				JSONObject result = modelListJson();
				send(output, 200, "application/json", result.toString());
				return;
			}
			if ("POST".equals(method) && ("/v1/chat/completions".equals(pathname)
				|| "/api/neuria/chat".equals(pathname)
				|| "/api/office/chat".equals(pathname)
				|| "/api/areaway/chat".equals(pathname))) {
				handleChat(output, body);
				return;
			}

			send(output, 404, "application/json", "{\"error\":{\"message\":\"Rota não encontrada.\"}}");
		} catch (Exception error) {
			Log.e(TAG, "Request failed", error);
		}
	}

	private JSONObject statusJson() {
		try {
			JSONObject result = new JSONObject();
			result.put("status", "ok");
			result.put("api", "neuria-openai-compatible-v1");
			result.put("apps", new JSONArray(new String[]{"neuria-chat", "neuria-office", "area-way"}));
			result.put("cloud", new JSONArray(new String[]{
				"cloud/bing-copilot",
				"cloud/google-ai-mode",
				"cloud/gemini-web",
				"cloud/chatgpt-web"
			}));
			result.put("ollama", serviceStatus("ollama_url", "/api/tags"));
			result.put("opencode", serviceStatus("openai_url", "/v1/models"));
			JSONObject gguf = new JSONObject();
			gguf.put("engine", false);
			gguf.put("models", new JSONArray());
			result.put("gguf", gguf);
			return result;
		} catch (Exception error) {
			return new JSONObject();
		}
	}

	private JSONObject serviceStatus(String preference, String endpoint) {
		JSONObject result = new JSONObject();
		try {
			String base = cleanBase(prefs.getString(preference, ""));
			result.put("ok", false);
			result.put("count", 0);
			if (base.isEmpty()) return result;
			HttpURLConnection connection = (HttpURLConnection) new URL(base + endpoint).openConnection();
			connection.setConnectTimeout(2500);
			connection.setReadTimeout(2500);
			connection.setRequestMethod("GET");
			int code = connection.getResponseCode();
			if (code >= 200 && code < 300) {
				String text = readConnection(connection);
				JSONObject root = new JSONObject(text);
				int count = root.optJSONArray("models") != null
					? root.optJSONArray("models").length()
					: root.optJSONArray("data") != null ? root.optJSONArray("data").length() : 0;
				result.put("ok", true);
				result.put("count", count);
			}
		} catch (Exception ignored) {}
		return result;
	}

	private JSONObject modelListJson() {
		try {
			JSONArray data = new JSONArray();
			String[][] cloud = {
				{"cloud/bing-copilot", "Copilot · Online", "bing-copilot"},
				{"cloud/google-ai-mode", "Gemini · Modo IA", "google-ai-mode"},
				{"cloud/gemini-web", "Gemini (Google)", "gemini-web"},
				{"cloud/chatgpt-web", "ChatGPT (OpenAI)", "chatgpt-web"}
			};
			for (String[] model : cloud) {
				JSONObject item = new JSONObject();
				item.put("id", model[0]);
				item.put("name", model[1]);
				item.put("object", "model");
				item.put("in_cache", true);
				item.put("owned_by", "areaway-cloud");
				item.put("tags", new JSONArray(new String[]{"cloud", "areaway"}));
				JSONObject meta = new JSONObject();
				meta.put("category", "cloud");
				meta.put("provider", model[2]);
				item.put("meta", meta);
				data.put(item);
			}

			String ollamaBase = cleanBase(prefs.getString("ollama_url", ""));
			if (!ollamaBase.isEmpty()) {
				try {
					HttpURLConnection connection = (HttpURLConnection) new URL(ollamaBase + "/api/tags").openConnection();
					connection.setConnectTimeout(2500);
					connection.setReadTimeout(2500);
					String text = readConnection(connection);
					JSONArray models = new JSONObject(text).optJSONArray("models");
					if (models != null) for (int i = 0; i < models.length(); i++) {
						JSONObject source = models.optJSONObject(i);
						if (source == null) continue;
						JSONObject item = new JSONObject();
						String id = source.optString("name");
						item.put("id", id);
						item.put("name", id);
						item.put("object", "model");
						item.put("in_cache", true);
						item.put("owned_by", "ollama");
						item.put("tags", new JSONArray(new String[]{"ollama", "local"}));
						data.put(item);
					}
				} catch (Exception ignored) {}
			}

			JSONObject root = new JSONObject();
			root.put("object", "list");
			root.put("data", data);
			root.put("models", data);
			return root;
		} catch (Exception error) {
			return new JSONObject();
		}
	}

	private void handleChat(OutputStream output, String body) {
		try {
			JSONObject payload = new JSONObject(body);
			String model = payload.optString("model");
			String prompt = lastUserText(payload.optJSONArray("messages"));

			String text;
			if ("cloud/bing-copilot".equals(model)) {
				JSONObject copilotPayload = new JSONObject();
				copilotPayload.put("message", prompt);
				text = postJson("https://area-way-search.netlify.app/api/office-copilot", copilotPayload.toString());
				JSONObject result = new JSONObject(text);
				text = result.optString("text");
			} else if (model.startsWith("cloud/")) {
				String provider = model.equals("cloud/google-ai-mode") ? "google"
					: model.equals("cloud/gemini-web") ? "gemini"
					: model.equals("cloud/chatgpt-web") ? "chatgpt" : "copilot";
				text = getAreaWayProvider(provider, prompt);
			} else {
				text = proxyLocalChat(model, payload);
			}

			JSONObject choice = new JSONObject();
			JSONObject message = new JSONObject();
			message.put("role", "assistant");
			message.put("content", text);
			choice.put("index", 0);
			choice.put("message", message);
			choice.put("finish_reason", "stop");
			JSONObject response = new JSONObject();
			response.put("id", "chatcmpl-neuria-mobile");
			response.put("object", "chat.completion");
			response.put("model", model);
			response.put("choices", new JSONArray().put(choice));
			send(output, 200, "application/json", response.toString());
		} catch (Exception error) {
			String safe = error.getMessage() == null ? "Falha ao processar o pedido." : error.getMessage();
			send(output, 502, "application/json", "{\"error\":{\"message\":\"" + jsonEscape(safe) + "\"}}");
		}
	}

	private String proxyLocalChat(String model, JSONObject payload) throws Exception {
		String ollama = cleanBase(prefs.getString("ollama_url", ""));
		String openai = cleanBase(prefs.getString("openai_url", ""));
		String[] bases = ollama.isEmpty() ? new String[]{openai} : openai.isEmpty()
			? new String[]{ollama} : new String[]{ollama, openai};
		for (String base : bases) {
			if (base.isEmpty()) continue;
			String endpoint = base + "/v1/chat/completions";
			try {
				String response = postJson(endpoint, payload.toString());
				JSONObject root = new JSONObject(response);
				JSONArray choices = root.optJSONArray("choices");
				if (choices != null && choices.length() > 0) {
					JSONObject first = choices.optJSONObject(0);
					JSONObject message = first.optJSONObject("message");
					if (message != null) return message.optString("content");
					JSONObject delta = first.optJSONObject("delta");
					if (delta != null) return delta.optString("content");
				}
				return root.optString("response");
			} catch (Exception ignored) {}
		}
		throw new Exception("Nenhum serviço local disponível para " + model);
	}

	private String getAreaWayProvider(String provider, String prompt) throws Exception {
		String url = "https://area-way-search.netlify.app/.netlify/functions/search-stream"
			+ "?lean=1&ai=" + provider + "&query=" + java.net.URLEncoder.encode(prompt, "UTF-8");
		HttpURLConnection connection = (HttpURLConnection) new URL(url).openConnection();
		connection.setConnectTimeout(30000);
		connection.setReadTimeout(90000);
		connection.setRequestMethod("GET");
		String text = readConnection(connection);
		String fallback = "";
		for (String line : text.split("\\n")) {
			try {
				JSONObject event = new JSONObject(line);
				if (event.has("answer")) fallback = event.optJSONObject("answer").toString();
				if (event.has("summary")) fallback = event.optString("summary");
				if (event.has("data")) {
					JSONObject data = event.optJSONObject("data");
					if (data != null) {
						String summary = data.optString("summary");
						String answer = data.optString("answer");
						if (!summary.isEmpty()) fallback = summary;
						if (!answer.isEmpty()) fallback = answer;
					}
				}
			} catch (Exception ignored) {}
		}
		if (!fallback.isEmpty()) return fallback;
		throw new Exception("O fornecedor " + provider + " não devolveu uma resposta.");
	}

	private String postJson(String url, String json) throws Exception {
		HttpURLConnection connection = (HttpURLConnection) new URL(url).openConnection();
		connection.setRequestMethod("POST");
		connection.setRequestProperty("Content-Type", "application/json");
		connection.setRequestProperty("Accept", "application/json");
		connection.setConnectTimeout(30000);
		connection.setReadTimeout(90000);
		connection.setDoOutput(true);
		byte[] bytes = json.getBytes(StandardCharsets.UTF_8);
		connection.setFixedLengthStreamingMode(bytes.length);
		try (OutputStream output = connection.getOutputStream()) {
			output.write(bytes);
		}
		int code = connection.getResponseCode();
		String text = readConnection(code >= 400 ? connection.getErrorStream() : connection.getInputStream());
		if (code < 200 || code >= 300) {
			throw new Exception("HTTP " + code + ": " + text);
		}
		return text;
	}

	private String readConnection(HttpURLConnection connection) throws Exception {
		InputStream stream = connection.getInputStream();
		return readConnection(stream);
	}

	private String readConnection(InputStream stream) throws Exception {
		ByteArrayOutputStream bytes = new ByteArrayOutputStream();
		byte[] buffer = new byte[8192];
		int count;
		while ((count = stream.read(buffer)) >= 0) bytes.write(buffer, 0, count);
		return new String(bytes.toByteArray(), StandardCharsets.UTF_8);
	}

	private String lastUserText(JSONArray messages) throws Exception {
		if (messages == null) throw new Exception("Escreve uma mensagem antes de enviar.");
		for (int i = messages.length() - 1; i >= 0; i--) {
			JSONObject message = messages.optJSONObject(i);
			if (message != null && "user".equals(message.optString("role"))) return message.optString("content");
		}
		throw new Exception("Escreve uma mensagem antes de enviar.");
	}

	private String cleanBase(String value) {
		if (value == null) return "";
		String clean = value.trim();
		while (clean.endsWith("/")) clean = clean.substring(0, clean.length() - 1);
		return clean;
	}

	private String jsonEscape(String value) {
		return value.replace("\\", "\\\\").replace("\"", "\\\"").replace("\n", "\\n");
	}

	private void send(OutputStream output, int status, String contentType, String body) {
		try {
			byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
			String reason = status == 204 ? "No Content" : status >= 400 ? "Error" : "OK";
			String headers =
				"HTTP/1.1 " + status + " " + reason + "\r\n"
					+ "Content-Type: " + contentType + "; charset=utf-8\r\n"
					+ "Content-Length: " + bytes.length + "\r\n"
					+ "Cache-Control: no-store\r\n"
					+ "Access-Control-Allow-Origin: *\r\n"
					+ "Access-Control-Allow-Private-Network: true\r\n"
					+ "Access-Control-Allow-Headers: *\r\n"
					+ "Access-Control-Allow-Methods: GET,POST,PUT,DELETE,OPTIONS\r\n"
					+ "Connection: close\r\n\r\n";
			output.write(headers.getBytes(StandardCharsets.UTF_8));
			output.write(bytes);
			output.flush();
		} catch (Exception error) {
			Log.e(TAG, "Response failed", error);
		}
	}
}
