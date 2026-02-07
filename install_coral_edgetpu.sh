#!/bin/bash
# Install Coral EdgeTPU runtime and PyCoral library
# Run this script on a device with access to packages.cloud.google.com

set -e

echo "Adding Coral EdgeTPU apt repository..."
echo "deb https://packages.cloud.google.com/apt coral-edgetpu-stable main" | sudo tee /etc/apt/sources.list.d/coral-edgetpu.list

echo "Adding GPG key..."
curl https://packages.cloud.google.com/apt/doc/apt-key.gpg | sudo apt-key add -

echo "Updating apt..."
sudo apt update

echo "Installing libedgetpu1-max (maximum operating frequency)..."
sudo apt install -y libedgetpu1-max

echo "Installing python3-pycoral..."
sudo apt install -y python3-pycoral

echo "Coral EdgeTPU installation complete."
