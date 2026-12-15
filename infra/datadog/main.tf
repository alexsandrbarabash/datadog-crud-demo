locals {
  scope = "service:crud-demo,env:${var.env}"
  tags  = ["service:crud-demo", "env:${var.env}", "managed_by:terraform"]
}

# Enable globally aggregated percentiles in code, rather than clicking a toggle in Datadog.
# These metric settings are organization-wide, shared by all envs with this metric name.
resource "datadog_metric_tag_configuration" "duration" {
  metric_name         = "crud_demo.http.duration_ms"
  metric_type         = "distribution"
  tags                = ["service", "env", "method", "route", "status_class"]
  include_percentiles = true
}

resource "datadog_metric_tag_configuration" "counters" {
  for_each    = toset(["crud_demo.http.requests", "crud_demo.http.server_errors"])
  metric_name = each.value
  metric_type = "count"
  tags        = ["service", "env", "method", "route", "status_class"]
}

resource "datadog_metric_metadata" "duration" {
  metric = "crud_demo.http.duration_ms"
  unit   = "millisecond"
}

resource "datadog_monitor" "slow_route" {
  name    = "[${var.env}] CRUD: p95 latency above ${var.latency_threshold_ms} ms"
  type    = "query alert"
  query   = "percentile(last_5m):p95:crud_demo.http.duration_ms{${local.scope}} by {route,method} > ${var.latency_threshold_ms}"
  message = <<-EOT
    {{#is_alert}}The route's p95 response time over the last 5 minutes exceeded ${var.latency_threshold_ms} ms. Check the CRUD dashboard and disable demo delay headers when finished.{{/is_alert}}
    {{#is_recovery}}Response times have recovered.{{/is_recovery}}
    @${var.alert_email}
  EOT
  monitor_thresholds {
    critical = var.latency_threshold_ms
  }
  require_full_window = false
  on_missing_data     = "resolve"
  include_tags        = true
  tags                = local.tags
  depends_on          = [datadog_metric_tag_configuration.duration]
}

resource "datadog_monitor" "server_errors" {
  name    = "[${var.env}] CRUD: more than ${var.error_count_threshold} server errors per route in 5 minutes"
  type    = "query alert"
  query   = "sum(last_5m):sum:crud_demo.http.server_errors{${local.scope}} by {route,method}.as_count() > ${var.error_count_threshold}"
  message = <<-EOT
    {{#is_alert}}The route returned more than ${var.error_count_threshold} HTTP 5xx responses in the last 5 minutes. Check the CRUD dashboard and disable demo failure headers when finished.{{/is_alert}}
    {{#is_recovery}}The server error count has recovered.{{/is_recovery}}
    @${var.alert_email}
  EOT
  monitor_thresholds {
    critical = var.error_count_threshold
  }
  require_full_window = false
  on_missing_data     = "resolve"
  include_tags        = true
  tags                = local.tags
}

resource "datadog_dashboard_json" "crud" {
  dashboard  = templatefile("${path.module}/dashboard.json.tftpl", { env = var.env, scope = local.scope })
  depends_on = [datadog_metric_tag_configuration.duration]
}
