terraform {
  required_version = ">= 1.6, < 2.0"
  required_providers {
    datadog = {
      source  = "DataDog/datadog"
      version = "~> 4.33.0"
    }
  }
}

# API and application keys come from DATADOG_API_KEY / DATADOG_APP_KEY.
provider "datadog" {
  api_url = "https://api.${var.datadog_site}/"
}
