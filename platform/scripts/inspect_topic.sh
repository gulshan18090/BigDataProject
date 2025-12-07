#!/bin/bash
# Inspect messages in a topic
if [ -z "$1" ]; then
  echo "Usage: ./inspect_topic.sh <topic_name>"
  exit 1
fi

docker exec -it kafka kafka-console-consumer --bootstrap-server localhost:9092 --topic $1 --from-beginning --max-messages 10
